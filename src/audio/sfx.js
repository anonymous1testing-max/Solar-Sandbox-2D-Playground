// Solar Sandbox 2D — procedurally synthesized sound effects (Web Audio).
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// No audio files: every sound is generated at runtime from oscillators and
// filtered noise, so all sound effects are original to this project.

export class Sfx {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.lastPlay = new Map();
  }

  /** Must be called from a user gesture (mobile browsers require it). */
  unlock() {
    if (!this.enabled) return;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    if (!this.ctx) {
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.7;
      const comp = ctx.createDynamicsCompressor();
      this.master.connect(comp);
      comp.connect(ctx.destination);
      // shared white-noise buffer
      const len = ctx.sampleRate * 1;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      let s = 12345;
      for (let i = 0; i < len; i++) {
        s = (s * 1103515245 + 12345) >>> 0;
        d[i] = (s / 4294967296) * 2 - 1;
      }
      this.buildLoops();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.stopLoops();
    if (this.master) this.master.gain.value = on ? 0.7 : 0;
  }

  buildLoops() {
    const ctx = this.ctx;
    // motor hum: two detuned saws through a lowpass
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    this.motorOsc = [ctx.createOscillator(), ctx.createOscillator()];
    this.motorOsc[0].type = 'sawtooth';
    this.motorOsc[1].type = 'square';
    for (const o of this.motorOsc) { o.frequency.value = 50; o.connect(lp); o.start(); }
    lp.connect(this.motorGain);
    this.motorGain.connect(this.master);
    // thruster roar: looped noise through a bandpass
    this.thrustGain = ctx.createGain();
    this.thrustGain.gain.value = 0;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 0.7;
    this.thrustFilter = bp;
    src.connect(bp);
    bp.connect(this.thrustGain);
    this.thrustGain.connect(this.master);
    src.start();
  }

  setMotor(level) {
    if (!this.ctx || !this.motorGain) return;
    const t = this.ctx.currentTime;
    const f = 38 + Math.min(level, 40) * 7;
    this.motorOsc[0].frequency.setTargetAtTime(f, t, 0.05);
    this.motorOsc[1].frequency.setTargetAtTime(f * 1.505, t, 0.05);
    this.motorGain.gain.setTargetAtTime(this.enabled && level > 0.05 ? Math.min(0.07, 0.015 + level * 0.004) : 0, t, 0.08);
  }

  setThrust(n) {
    if (!this.ctx || !this.thrustGain) return;
    const t = this.ctx.currentTime;
    this.thrustGain.gain.setTargetAtTime(this.enabled && n > 0 ? Math.min(0.35, 0.12 + n * 0.06) : 0, t, 0.05);
    this.thrustFilter.frequency.setTargetAtTime(300 + Math.min(n, 6) * 60, t, 0.1);
  }

  stopLoops() {
    this.setMotor(0);
    this.setThrust(0);
  }

  // ---------------------------------------------------------------- building blocks
  tone(freq, dur, { type = 'sine', gain = 0.2, delay = 0, slide = 0, attack = 0.004 } = {}) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  burst(dur, { type = 'bandpass', freq = 1000, q = 1, gain = 0.3, delay = 0 } = {}) {
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** Play a named effect. Rate-limited per name. */
  play(name, opts = {}) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const minGap = name === 'impact' ? 0.06 : 0.03;
    if (now - (this.lastPlay.get(name) || -1) < minGap) return;
    this.lastPlay.set(name, now);
    switch (name) {
      case 'click':
        this.tone(1250, 0.04, { gain: 0.08 });
        break;
      case 'place':
        this.burst(0.07, { freq: 900, q: 3, gain: 0.35 });
        this.tone(230, 0.09, { gain: 0.18, slide: 0.7 });
        break;
      case 'drop':
        this.burst(0.05, { freq: 600, q: 3, gain: 0.2 });
        break;
      case 'snap':
        this.tone(1900, 0.12, { type: 'triangle', gain: 0.1 });
        this.tone(2850, 0.08, { type: 'sine', gain: 0.06, delay: 0.01 });
        this.burst(0.03, { type: 'highpass', freq: 3000, gain: 0.2 });
        break;
      case 'delete':
        this.tone(520, 0.14, { type: 'triangle', gain: 0.14, slide: 0.3 });
        this.burst(0.08, { freq: 500, gain: 0.12 });
        break;
      case 'break':
        this.burst(0.16, { type: 'highpass', freq: 1400, gain: 0.45 });
        this.tone(95, 0.18, { type: 'triangle', gain: 0.3, slide: 0.6 });
        break;
      case 'shatter':
        this.burst(0.25, { type: 'highpass', freq: 2500, gain: 0.35 });
        for (let i = 0; i < 6; i++) {
          this.tone(2400 + Math.random() * 3800, 0.12 + Math.random() * 0.2, { gain: 0.05, delay: i * 0.025 + Math.random() * 0.03 });
        }
        break;
      case 'impact': {
        const s = Math.min(1, Math.log10(1 + (opts.strength || 1)) / 2.2);
        if (s < 0.12) return;
        this.burst(0.12, { type: 'lowpass', freq: 260 + s * 400, gain: 0.5 * s });
        break;
      }
      case 'start':
        this.tone(440, 0.09, { type: 'triangle', gain: 0.12 });
        this.tone(660, 0.12, { type: 'triangle', gain: 0.12, delay: 0.08 });
        break;
      case 'stop':
        this.tone(660, 0.09, { type: 'triangle', gain: 0.1 });
        this.tone(440, 0.12, { type: 'triangle', gain: 0.1, delay: 0.07 });
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.3, { type: 'triangle', gain: 0.16, delay: i * 0.11 }));
        this.tone(1318.5, 0.6, { type: 'sine', gain: 0.1, delay: 0.46 });
        break;
      case 'fail':
        [392, 311.1, 261.6].forEach((f, i) => this.tone(f, 0.28, { type: 'square', gain: 0.05, delay: i * 0.16 }));
        break;
      case 'error':
        this.tone(150, 0.14, { type: 'square', gain: 0.06 });
        break;
      default:
        break;
    }
  }
}
