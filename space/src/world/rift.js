// Solar Sandbox: Space — the Rainbow Rift cascade.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Ported from the author's Globe Playground (rainbow-rift-cube, v226).
// Throw the cube hard at the ground (faster than 6 × its size per second and
// than √(8 g L)) and a rift opens where it lands:
//
//   0–3.2 s  the cube rises and spins up; a rainbow portal opens under it and
//            pulls in the models smaller than the cube in a spiral (ones about
//            its size are tugged and let go, bigger ones are left alone); a
//            wind vortex shoves and sways everything around;
//   3.2 s    a pillar of light bursts up into the sky, where a storm portal
//            opens 30 km up and 100 km across (on Earth);
//   3.7–15 s rainbow beams arc out up to 45 km and chain from where they land,
//            faster and faster;
//   then     for 30 s burning debris rains from the portal, lightning strikes,
//            and what stands under it chars and burns;
//   the end  the models it swallowed are put back, and the cube goes off in a
//            blinding flash that scorches the ground and chars what is near.

import { clamp, TAU } from '../core/units.js';
import { surfaceOf } from '../physics/explorer.js';
import { addCrater } from './impacts.js';
import { dmgOf, dS, centre, smooth } from './damage.js';

const APEX = 2000, RANGE = 45000, SUCK = 3.2, CHAIN = 11, RAIN_T = 30; // m, m, s
const TB = SUCK + 1.4;
const NB = 120, NRAIN = 700, NF = 160, NV = 240, NG = 300, NCLOUD = 60, NDUST = 260, NAURA = 24;
const rnd = (a, b) => a + Math.random() * (b - a);
const c01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sm = (x) => { x = c01(x); return x * x * (3 - 2 * x); };
const wrapS = (s, C) => ((s % C) + C) % C;
const sat = (a, b) => 1 - (1 - a) * (1 - b);

/** Hue (0..1) → [r, g, b] 0..1 (Globe Playground's rb with s, v). */
export function hsv(h, s, v) {
  h = (((h % 1) + 1) % 1) * 6;
  const f = h - Math.floor(h), p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  switch (Math.floor(h)) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

export class RiftEvent {
  constructor(fx, m) {
    this.fx = fx;
    this.m = m;
    this.body = m.body;
    const R = m.body.radius;
    this.C = TAU * R;
    this.t = 0;
    this.s = m.s;
    this.y0 = m.y; // the ground where it landed
    m.frozen = true; m.vs = 0; m.vy = 0; m.angV = 0;
    m.riftBusy = true;
    const unit = m.size;
    this.unit = unit;
    const cam = fx.game.camera;
    const viewW = cam ? cam.w / Math.max(cam.scale, 1e-12) : 200;
    this.R0 = Math.max(unit * 2.2, viewW * 0.022);
    this.H = this.R0 * 3.4;
    this.suckR = Math.min(50e3, Math.max(this.R0 * 8, 400));
    this.Hs = clamp(R * 0.012, 120, 30e3);
    this.Rp = clamp(R * 0.2, 100, 50e3);
    this.Tf = clamp(2.2 + (this.Hs / 1000) * 0.35, 2.5, 12);
    this.endAll = SUCK + 2.2 + RAIN_T;
    this.flash = 0; this.nextS = 1.6; this.burst = false;
    this.acc = 0; this.F = rnd(50, 100); this.fired = false;
    this.landed = [];
    this.beams = []; this.imps = [];
    this.done = false;
    this.gl = 0; this.spin = 3; this.spinA = 0;
    // What it swallows: only models smaller than the cube.
    this.cap = [];
    let big = 0;
    for (const o of fx.game.models) {
      if (o === m || o.body !== m.body || o.held || o.frozen) continue;
      const d0 = dS(this.s, o.s, this.C);
      if (Math.abs(d0) > this.suckR) continue;
      const wt = 1 - sm((o.size / Math.max(unit, 1e-9) - 0.7) / 0.6);
      if (wt < 0.05) { big++; continue; }
      this.cap.push({ o, w: wt, d: Math.abs(d0), ph: d0 >= 0 ? 0 : Math.PI, s: o.s, y: o.y, yaw: o.yaw, ang: o.ang, gone: false, done: false });
      o.frozen = true; o.vs = 0; o.vy = 0; o.angV = 0;
    }
    this.capSet = new Set(this.cap.map((c) => c.o));
    // The vortex of dust, the storm clouds round the pillar, the rain and its fires, the gas ring, the cloud band.
    this.WR = Math.max(this.R0 * 14, this.suckR * 1.2);
    this.dust = Array.from({ length: NDUST }, () => ({ a: rnd(0, TAU), r: rnd(0.08, 1) * this.WR, h: rnd(0, 1), s: rnd(0.6, 1.4), g: rnd(0.35, 0.7) }));
    this.aura = Array.from({ length: NAURA }, () => ({ a: rnd(0, TAU), h: rnd(0.05, 0.95), r: rnd(1.6, 4.2), k: rnd(0.7, 1.3), f: 0 }));
    this.vort = Array.from({ length: NV }, () => ({ a: rnd(0, TAU), f: Math.random(), s: rnd(0.35, 0.9), r: rnd(0.55, 1) }));
    this.rain = Array.from({ length: NRAIN }, () => { const r = Math.sqrt(Math.random()) * this.Rp * 0.97; return { x: r * Math.cos(rnd(0, TAU)), u: Math.random(), w: Math.random() }; });
    this.fires = [];
    this.gas = Array.from({ length: NG }, () => ({ al: rnd(0, TAU), rr: rnd(0.97, 1.05), mr: this.Rp * rnd(0.02, 0.085), mp: rnd(0, TAU), sp: rnd(0.7, 1.3), w: Math.random() }));
    this.clouds = Array.from({ length: NCLOUD }, () => ({ f: Math.sqrt(rnd(0.3, 1.12)), al: rnd(0, TAU), h: rnd(0.78, 0.97), g: rnd(0.2, 0.38) }));
    this.bolt = null;
    this.wind = new Map();
    this.burn = new Map();
    fx.toast(`Rainbow Rift: portal open — ${this.cap.length} small model(s) pulled in${big ? `, ${big} bigger one(s) left alone` : ''}…`);
  }

  ground(s) { return this.fx.ground(this.body, s); }

  // ---- rainbow beams ----------------------------------------------------
  fire(from, gen) {
    if (this.beams.length >= NB) return;
    const D = gen ? rnd(2000, 0.55 * RANGE) : rnd(0.35 * RANGE, RANGE);
    const dir = Math.random() < 0.5 ? -1 : 1;
    this.beams.push({ sA: from, sB: from + dir * D, t: 0, T: rnd(1, 1.5) * (1 - 0.45 * c01((this.t - SUCK - 0.5) / CHAIN)), hue: Math.random(), ap: APEX * rnd(0.85, 1.15), gen });
  }

  /** A point along a beam: s and height above the ground. */
  arc(b, u) {
    const s = b.sA + (b.sB - b.sA) * u;
    return [s, this.ground(s) + b.ap * Math.pow(Math.sin(Math.PI * u), 0.62)];
  }

  impact(s, hue) {
    this.landed.push(s);
    if (this.landed.length > 40) this.landed.shift();
    const cam = this.fx.game.camera;
    const sz = Math.max(20, (cam ? cam.w / Math.max(cam.scale, 1e-12) : 2000) * 0.012);
    const gy = this.ground(s);
    this.imps.push({ s, y: gy, t: 0, hue, sz });
    // Sparks.
    for (let k = 0; k < 14; k++) {
      const c = hsv(hue + rnd(-0.15, 0.15), 0.7, 1);
      this.fx.em('spark', this.body, s, gy, rnd(-1, 1) * sz * 2, sz * rnd(2, 5), rnd(0.6, 1) / 1.3, sz * 0.35, sz * 0.2, { col: `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`, gr: 0, drag: 0, rise: -sz * 14 });
    }
    // A small burn and crack where it lands on a model.
    for (const o of this.fx.game.models) {
      if (o === this.m || o.body !== this.body || o.frozen) continue;
      const d = Math.abs(dS(o.s, s, this.C));
      if (d > o.size * 0.8 + this.unit * 0.5) continue;
      const D = dmgOf(o), st = rnd(0.5, 1);
      D.burn = sat(D.burn, 0.12 * st); D.crk = sat(D.crk, 0.1 * st); D.scr = sat(D.scr, 0.15 * st);
    }
  }

  stepBeams(dt) {
    for (const b of this.beams) {
      b.t += dt;
      if (b.t >= b.T) {
        b.dead = true;
        this.impact(b.sB, b.hue);
        if (this.t - SUCK - 0.5 < CHAIN && Math.random() < 0.45) this.fire(b.sB, b.gen + 1);
      }
    }
    this.beams = this.beams.filter((b) => !b.dead);
    for (const I of this.imps) I.t += dt;
    this.imps = this.imps.filter((I) => I.t < 0.9);
  }

  // ---- the storm ---------------------------------------------------------
  strike() {
    const x = (Math.random() * 2 - 1) * this.Rp * 0.85;
    const s = this.s + x, gy = this.ground(s);
    const pts = [];
    for (let k = 0; k <= 16; k++) {
      const edge = k === 0 || k === 16;
      pts.push([s + (edge ? 0 : this.Hs * 0.045 * rnd(-1, 1)), gy + this.Hs * (1 - k / 16) * 0.96]);
    }
    this.bolt = { pts, s, gy };
    this.flash = Math.max(this.flash, 1);
  }

  stepSky(dt) {
    const t = this.t;
    const I = sm((t - SUCK - 1.4) / 4) * (1 - sm((t - this.endAll + 4) / 3.6));
    this.I = I;
    this.open = sm((t - SUCK - 0.6) / 3.5) * (1 - sm((t - this.endAll + 3.2) / 3));
    this.cloudO = 0.17 * sm((t - SUCK - 0.8) / 2.5) * (1 - sm((t - this.endAll + 3.2) / 3));
    if (I > 0.003) {
      const act = Math.floor(NRAIN * I), adv = dt / this.Tf;
      for (let i = 0; i < NRAIN; i++) {
        const r = this.rain[i];
        r.u += adv;
        if (r.u >= 1) { r.u -= 1; if (i < act && Math.random() < 0.4) this.spawnFire(this.s + r.x); }
        r.on = i < act;
      }
    } else for (const r of this.rain) r.on = false;
    this.flash = Math.max(0, this.flash - dt * 5);
    if (I > 0.5) { this.nextS -= dt; if (this.nextS <= 0) { this.nextS = rnd(1.1, 3.4); this.strike(); } }
    // Edge burst: the rim flares, then a ring of gas spins up and spreads.
    if (!this.burst && t >= TB) { this.burst = true; this.flash = 1.6; this.strike(); }
    const fade = 1 - sm((t - this.endAll + 4) / 3.5);
    this.env = sm((t - TB) / 0.5) * fade;
    this.skyB = t >= TB ? 1.8 * Math.exp(-(t - TB) * 1.2) + 0.45 * this.env : 0;
    if (this.env > 0.003) {
      const sd = 0.5 + 1.2 * Math.exp(-(t - TB) * 0.5);
      this.gasEx = 0.32 * sm((t - TB) / 3.5);
      for (const G of this.gas) { G.al += dt * G.sp * sd * 0.9; G.mp += dt * (1.4 + G.sp); }
    }
    for (const f of this.fires) f.life -= dt;
    this.fires = this.fires.filter((f) => f.life > 0);
    this.stepBurn(dt, I);
  }

  spawnFire(s) {
    if (this.fires.length >= NF) this.fires.shift();
    this.fires.push({ s, y: this.ground(s), life: rnd(3, 7), g: rnd(0.4, 0.9), b: rnd(0, 0.2) });
  }

  /** Nearby models (buildings, houses…) catch fire and char under the storm. */
  stepBurn(dt, I) {
    const t = this.t;
    if (!(I > 0.02 || this.burn.size)) return;
    for (const o of this.fx.game.models) {
      if (o === this.m || o.body !== this.body || o.frozen) continue;
      const ang = Math.abs(dS(this.s, o.s, this.C));
      let rec = this.burn.get(o);
      if (!rec) {
        if (ang > this.Rp * 0.97 || I < 0.05) continue;
        rec = { b: o.dmg?.char0 || 0, k: rnd(0.6, 1.4) };
        this.burn.set(o, rec);
      }
      const edge = t >= TB && t < TB + 2.5 && ang > this.Rp * 0.7 ? 0.25 : 0;
      rec.b = Math.min(1, rec.b + dt * (I * 0.14 * rec.k + edge));
      const fk = 0.75 + 0.25 * Math.sin(t * 13 + rec.k * 9);
      const D = dmgOf(o);
      D.char = 0.82 * rec.b;
      D.emb = rec.b * (0.55 + 0.45 * fk);
      o.riftFire = rec.b; o.riftFk = fk; o.riftK = rec.k;
      // Flames and smoke pouring off it.
      const c = centre(o), sz = Math.max(o.size, 0.05);
      if (rec.b > 0.02 && Math.random() < dt * 30 * rec.b) this.fx.em('fire', this.body, c.s + rnd(-0.4, 0.4) * sz, o.y + c.H * rnd(0.2, 0.9), 0, sz * rnd(0.3, 0.8), rnd(0.5, 1.2), sz * 0.25, sz * rnd(0.5, 0.9), { rise: sz * 0.5 });
      if (rec.b > 0.05 && Math.random() < dt * 8 * rec.b) this.fx.em('smoke', this.body, c.s, o.y + c.H, 0, sz * 0.3, rnd(4, 8), sz * 0.4, sz * rnd(2, 4), { drag: 0.3, rise: sz * 0.15 });
    }
  }

  /** The wind physically shoves the models around the cube (not the ones it swallows), and they sway. */
  stepWind(dt, W) {
    if (!(W > 0.01)) return;
    const t = this.t;
    for (const o of this.fx.game.models) {
      if (o === this.m || this.capSet.has(o) || o.body !== this.body || o.held || o.frozen) continue;
      const d0 = dS(this.s, o.s, this.C), d = Math.abs(d0);
      let w = this.wind.get(o);
      if (!w) { if (d > this.WR || d < 1e-6) continue; w = { d, ph: d0 >= 0 ? 0 : Math.PI, k: rnd(0, TAU), ang: o.ang }; this.wind.set(o, w); }
      if (w.d > this.WR) continue;
      const f = W * (1 - w.d / this.WR), mass = Math.max(0.3, o.size / Math.max(this.unit, 1e-6));
      const v = (f * this.unit * 1.5) / mass, dph = Math.min(0.2, (v * dt) / w.d);
      // Round the cube: side-on, it slides across in front of it and back.
      w.ph += dph;
      o.s = this.s + w.d * Math.cos(w.ph);
      o.ang = w.ang + (f * 0.22) / Math.sqrt(mass) * (0.6 + 0.4 * Math.sin(t * 4 + w.k)) * Math.cos(w.k);
    }
  }

  step(dt) {
    if (this.done) return;
    const game = this.fx.game, m = this.m;
    if (!game.models.includes(m) || !game.sys.bodies.includes(this.body)) { this.finish(false); return; }
    this.t += dt;
    const t = this.t;
    const end = SUCK + 0.5 + CHAIN;
    this.openP = sm(t / 0.6) * (1 - sm((t - end - 1.2) / 1.2));
    const flare = c01((t - SUCK) / 0.35) * (1 - c01((t - SUCK - 1.4) / 2.5));
    this.gl = (0.3 + 0.7 * sm(t / SUCK) + 1.6 * flare) * (t > this.endAll - 3 ? 1 - sm((t - this.endAll + 3) / 2.5) : 1);
    // The cube spins faster and faster, glows, hovers.
    this.spin = t < this.endAll - 2.5 ? Math.min(420, 3 * Math.exp(1.15 * t)) : 0.7 + (this.spin - 0.7) * (1 - Math.min(1, dt * 1.2));
    m.spinV = this.spin; m.riftGl = this.gl;
    m.y = this.y0 + this.unit * 1.2 * sm(t / SUCK) * (1 - sm((t - this.endAll + 3) / 1.5));
    m.ang *= Math.exp(-dt * 3);
    const gx = sm((t - 1) / (SUCK + 2));
    this.gx = gx;
    this.RX = this.R0 + (Math.max(this.R0, this.Rp) - this.R0) * gx;
    this.ZL = this.Hs * gx;
    for (const s of this.vort) { s.f = (s.f + dt * s.s * (0.25 + this.gl * 1.1)) % 1; s.a += dt * (2 + 6 * s.f); }
    this.pk = c01((t - SUCK) / 0.25) * (1 - c01((t - this.endAll + 3) / 2.5));
    this.hb = sm((t - SUCK) / 1.1);
    this.stepSky(dt);
    // Storm: the dust vortex, the clouds round the pillar, and the wind.
    const W = sm(t / SUCK) * (t > this.endAll - 3 ? 1 - sm((t - this.endAll + 3) / 2.5) : 1) * (0.6 + 0.4 * c01(this.gl));
    this.W = W;
    for (const q of this.dust) {
      const rn = Math.max(q.r / this.WR, 0.04);
      q.a += dt * W * q.s * (1.2 / rn); q.r -= dt * W * this.WR * 0.05 * q.s; q.h += dt * W * (0.15 + 0.6 * (1 - rn)) * q.s;
      if (q.r < this.WR * 0.05 || q.h > 1) { q.r = this.WR * rnd(0.6, 1); q.h = rnd(0, 0.1); q.a = rnd(0, TAU); }
    }
    for (const c of this.aura) { c.a += dt * (0.5 + 0.9 / c.r) * c.k; c.f = Math.max(0, c.f - dt * 5); }
    if (this.pk > 0.01 && Math.random() < dt * 6) this.aura[(Math.random() * this.aura.length) | 0].f = 1;
    if (this.pk > 0.01 && Math.random() < dt * 1.2 * this.pk) this.strike();
    this.stepWind(dt, W);
    // Suction: smaller models are pulled in; ones about its size are only tugged and let go.
    const p = sm(t / SUCK);
    for (const c of this.cap) {
      const o = c.o;
      if (c.done) continue;
      const full = c.w > 0.97;
      if (full && t >= SUCK) { if (!c.gone) { c.gone = true; o.hidden = true; } continue; }
      if (!full && t >= SUCK + 1.2) { this.restore(c); c.done = true; continue; }
      const q = t < SUCK ? c.w * p : c.w * (1 - sm((t - SUCK) / 1.2));
      const d = c.d * (1 - q), ph = c.ph + q * TAU * 2.2;
      o.s = this.s + d * Math.cos(ph);
      o.y = c.y + q * this.H * 0.9;
      o.yaw += dt * (3 + 12 * q);
      o.vscale = 1 - 0.92 * q;
    }
    // Rainbow beams, chaining from where they land, faster and faster.
    if (t >= SUCK + 0.5 && t < end) {
      if (!this.fired) { this.fired = true; this.fire(this.s, 0); }
      const ct = t - SUCK - 0.5;
      this.acc += Math.pow(this.F, ct / CHAIN) * dt;
      while (this.acc >= 1) { this.acc -= 1; this.fire(this.landed.length && Math.random() < 0.9 ? this.landed[(Math.random() * this.landed.length) | 0] : this.s, 1); }
    }
    this.stepBeams(dt);
    if (t >= Math.max(end, this.endAll) && !this.beams.length) this.finish(true);
  }

  restore(c) {
    const o = c.o;
    o.s = c.s; o.y = c.y; o.yaw = c.yaw; o.ang = c.ang; o.vscale = 1; o.hidden = false; o.frozen = false;
    o.vs = 0; o.vy = 0; o.angV = 0;
  }

  finish(boom) {
    this.done = true;
    for (const c of this.cap) if (!c.done) this.restore(c);
    for (const [o, w] of this.wind) o.ang = w.ang;
    for (const [o, rec] of this.burn) { const D = dmgOf(o); D.char = 0.82 * rec.b * 0.8; D.char0 = rec.b * 0.8; D.emb = 0; o.riftFire = 0; }
    const m = this.m;
    m.riftBusy = false; m.spinV = 0.7; m.riftGl = 0; m.frozen = false;
    if (!boom) return;
    this.fx.toast('Rainbow Rift cascade complete — models restored.');
    this.fx.booms.push(new RiftBoom(this.fx, m, this));
  }
}

/** The end: the cube goes off in a blinding flash; the ground is scorched and nearby models charred by distance. */
export class RiftBoom {
  constructor(fx, m, a) {
    this.fx = fx;
    this.m = m;
    this.body = m.body;
    this.C = TAU * m.body.radius;
    this.s = m.s;
    this.y = a.y0;
    this.unit = a.unit;
    this.BR = Math.max(a.unit * 90, 250);
    this.t = 0;
    this.gone = false;
    this.done = false;
    this.hit = [];
    for (const o of fx.game.models) {
      if (o === m || o.body !== m.body || o.frozen) continue;
      const d = Math.abs(dS(this.s, o.s, this.C));
      if (d > this.BR) continue;
      const sev = Math.pow(1 - d / this.BR, 1.2);
      const D = dmgOf(o);
      D.char = sat(D.char || 0, 0.9 * sev);
      D.crk = sat(D.crk, 0.5 * sev); D.burn = sat(D.burn, 0.6 * sev);
      this.hit.push({ o, sev });
    }
    this.scorch = { body: this.body, s: this.s, r: this.BR * 0.55, age: 0, life: 420, boom: this };
    fx.scorches.push(this.scorch);
    // A crater (Globe Playground digs one sized max(8 × the cube, 40 m)).
    const Df = Math.max(a.unit * 8, 40);
    addCrater(this.body, surfaceOf(this.body), this.s, Df, Df / 5);
    fx.game.emit('crater', { body: this.body });
    fx.toast(`💥 The Rainbow Rift cube exploded${this.hit.length ? `: ${this.hit.length} model(s) scorched` : ''}`);
  }

  get fk() { const t = this.t; return t < 0.18 ? sm(t / 0.18) : Math.exp(-(t - 0.18) * 1.6); }

  step(dt) {
    this.t += dt;
    const t = this.t;
    // The flash on the screen, fading with distance from the view.
    if (t < 1.5) this.fx.flash = Math.max(this.fx.flash, this.fk * 0.95 * this.near());
    if (t < 6) for (const h of this.hit) { const D = dmgOf(h.o); D.emb = clamp(h.sev * Math.exp(-t / 4) * 1.5, 0, 1); }
    else if (!this.cool) { this.cool = true; for (const h of this.hit) dmgOf(h.o).emb = 0; }
    if (!this.gone && t > 0.12) {
      this.gone = true;
      const i = this.fx.game.models.indexOf(this.m);
      if (i >= 0) { this.fx.game.models.splice(i, 1); this.fx.game.emit('models'); }
    }
    this.scorch.k = 0.92 * sm(t / 0.8) * (t > 300 ? Math.max(0, 1 - (t - 300) / 120) : 1);
    this.scorch.grow = 0.3 + 0.7 * sm(t / 1.4);
    if (t > 6 && t > 2.2) this.done = true; // (the scorch mark stays on its own)
  }

  /** 1 when the view is on the blast, fading out 40 blast radii away. */
  near() {
    const cam = this.fx.game.camera;
    if (!cam || !cam.toScreen) return 1;
    const b = this.body, R = b.radius, th = this.s / R + this.fx.game.sys.planarAngle(b);
    const P = cam.toScreen(b, (R + this.y) * Math.cos(th), (R + this.y) * Math.sin(th), [0, 0]);
    const dpx = Math.hypot(P[0] - cam.w / 2, P[1] - cam.h / 2) / Math.max(cam.scale, 1e-12);
    const view = Math.max(cam.w, cam.h) / Math.max(cam.scale, 1e-12);
    return c01(1 - Math.max(dpx, view * 0.5) / (this.BR * 40));
  }
}

export { SUCK, TB, CHAIN, RAIN_T, wrapS };
