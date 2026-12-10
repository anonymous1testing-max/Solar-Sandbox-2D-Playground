// Solar Sandbox: Space — the Stellar Core going critical.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Ported from the author's Globe Playground (stellar-core-vfx, v117–v120).
// Throw the core hard at the ground (faster than about 0.6 × its size per
// second) and it is destroyed and goes critical where it hit:
//
//   0–24 s   it swells 150-fold into a churning ball of plasma, boiling
//            the ground (or the sea) away under it and throwing out glowing
//            fragments,
//   24–33 s  it holds, pulsing and shedding its outer layers as glowing
//            shells, then
//   33–47 s  it collapses, with a shock ring racing out, and
//   47 s     a white flash; then it is over.
// (Bigger cores take longer: a Sun-sized one swells for over two minutes.)
// A core born in space, or whose world has boiled away, drifts on under
// gravity. One bigger than a star it touches slowly eats that star.
//
// Anything near it heats up (radiant heat ahead of the front, pulsing plasma
// jets at it, and being engulfed), chars and catches fire (on Earth), and is
// burned away once swallowed. The star is a gas: what touches it dents its
// skin, and the dent rings like a bubble.

import { clamp, TAU } from '../core/units.js';
import { surfaceOf } from '../physics/explorer.js';
import { oceanOf } from './ocean.js';
import { smooth, thOf, dmgOf, dS, centre, gravity } from './damage.js';
import { frameToSpace } from './models.js';
import { sound } from '../core/sound.js';

const WOB_N = 6;
/** How many times its own size a critical core swells to. */
export const PEAK = 150;

/**
 * A star of radius r centred at (X, Y) cooks the worlds round it: a world the
 * star fills the sky of, and has grown bigger than, heats up (glowing seams,
 * then a sea of boiling magma: body._heatT, 0…1.6); one swallowed whole
 * boils away inside it after a moment (swallow(b) is called).
 */
export function stellarHeat(sys, X, Y, r, dt, swallow, skip = null) {
  for (const b of [...sys.bodies]) {
    if (b.kind === 'star' || b === skip) continue;
    const d = Math.hypot(b.x - X, b.y - Y);
    const heat = 1.6 * smooth(0.2, 1.0, r / Math.max(d, 1)) * smooth(0.1, 2.0, r / b.radius);
    if (heat > (b._heatT || 0)) b._heatT = heat;
    if (d + b.radius < r) {
      // Inside: it melts and boils away, the faster the more the star dwarfs it.
      b._vapT = (b._vapT || 0) + dt;
      if (b._vapT > clamp(2.5 * Math.sqrt(b.radius / r) + 0.6, 0.6, 3)) { b._vapT = 0; swallow(b); }
    } else if (b._vapT) b._vapT = Math.max(0, b._vapT - dt);
  }
}

/**
 * A star of radius r at (X, Y) touching a smaller star eats it, slowly: the
 * smaller star loses mass (and shrinks with it) as a stream of its plasma
 * pours into the bigger one. It is gone once almost nothing is left.
 * A star as big or bigger is left alone.
 */
export function stellarFeed(fx, X, Y, r, dt) {
  const g = fx.game, sys = g.sys;
  for (const b of [...sys.bodies]) {
    if (b.kind !== 'star' || !(r > b.radius)) continue;
    const d = Math.hypot(b.x - X, b.y - Y);
    if (d >= r + b.radius) continue;
    if (!b._r0) { b._r0 = b.radius; b._gm0 = b.gm; fx.toast(`🌟 The stellar core is eating ${b.name}`); }
    const over = clamp((r + b.radius - d) / (2 * b.radius), 0, 1);
    const rate = 0.02 * (0.3 + over) * Math.min(3, r / b.radius); // of its mass, per second (a minute or more to eat it)
    const keep = Math.exp(-rate * dt);
    b.gm *= keep;
    b.radius *= Math.cbrt(keep);
    // Its plasma streams off the side facing the core, swirling in.
    const th = Math.atan2(Y - b.y, X - b.x), R = b.radius;
    const n = cnt(dt * 60 * (0.4 + over), 24);
    for (let k = 0; k < n; k++) {
      const a = th + rnd(-0.5, 0.5), sp = R * rnd(0.25, 0.8);
      const s0 = (a - sys.planarAngle(b)) * R;
      fx.em(Math.random() < 0.65 ? 'plasma' : 'fire', b, s0, R * rnd(0, 0.05), (th - a) * sp * 0.8 + sp * rnd(-0.3, 0.3), sp, rnd(1.5, 3.5), R * rnd(0.03, 0.07), R * rnd(0.15, 0.35), { drag: 0.15 });
    }
    if (b.radius < b._r0 * 0.12 || (d + b.radius < r && b.radius < b._r0 * 0.35)) {
      const name = b.name;
      g.removeBody(b);
      fx.toast(`🌟 ${name} was eaten by the stellar core`);
      sound.vaporize(fx.nearOf(X, Y, r));
    }
  }
}

/** Move a free-floating star (its world gone, or born in space) for h seconds under everything's gravity. */
export function driftAnchor(a, sys, h) {
  // The bodies have already moved on to the end of these h seconds: pull toward
  // where each one was at that moment (back along its path), not where it will be.
  const acc = (back) => {
    let ax = 0, ay = 0, dyn = Infinity;
    for (const b of sys.bodies) {
      if (!(b.gm > 0)) continue;
      const dx = b.x - b.vx * back - a.x, dy = b.y - b.vy * back - a.y;
      // Inside a body the pull falls off toward its middle (as in a uniform ball).
      const r = Math.max(Math.hypot(dx, dy), b.radius), r3 = r * r * r;
      ax += (b.gm * dx) / r3; ay += (b.gm * dy) / r3;
      dyn = Math.min(dyn, r3 / b.gm);
    }
    return [ax, ay, dyn];
  };
  let left = h, guard = 0;
  while (left > 0 && guard++ < 400) {
    // Leapfrog: half a drift, a kick with everything where it is at the middle, half a drift.
    const hs = Math.min(left, 0.03 * Math.sqrt(acc(left)[2]));
    a.x += (a.vx * hs) / 2; a.y += (a.vy * hs) / 2;
    const [ax, ay] = acc(left - hs / 2);
    a.vx += ax * hs; a.vy += ay * hs;
    a.x += (a.vx * hs) / 2; a.y += (a.vy * hs) / 2;
    left -= hs;
  }
  if (left > 0) { a.x += a.vx * left; a.y += a.vy * left; }
}

const rnd = (a, b) => a + Math.random() * (b - a);
const cnt = (x, budget) => Math.max(0, Math.min(budget, Math.floor(x) + (Math.random() < x % 1 ? 1 : 0)));
const wrapS = (s, C) => ((s % C) + C) % C;

export class StellarEvent {
  constructor(fx, m) {
    this.fx = fx;
    this.body = m.body;
    this.C = TAU * m.body.radius;
    this.base = Math.max(m.size * 0.5, 1e-3);
    this.s = m.s;
    this.y = m.y + this.base; // its middle
    this.age = 0;
    // Bigger cores swell much more slowly (a 2 m one in 24 s, a world-sized one in
    // about 1¼ minutes, a Sun-sized one in over 2); they hold and collapse a little slower.
    const lg = Math.log10(Math.max(1, this.base));
    this.slow = 1 + 0.5 * lg;
    const sh = 1 + 0.2 * lg;
    this.expand = 24 * this.slow; this.hold = 9 * sh; this.collapse = 14 * sh; this.boom = 0.65;
    // Pulsing while it holds: it breathes and throws off its outer layers.
    this.period = 2.4 * Math.sqrt(sh);
    this.shells = []; this.pulseK = 0; this.lastPh = 0;
    this.anchor = null; // once its world has boiled away (or born in space): a free point
    this.lastT = fx.game.sys.t;
    this.wob = [];
    this.frags = [];
    this.vapR = 0; this.vapMax = 0; this.dent = null; this.dentT = 0;
    this.done = false;
    this.radius = this.base;
    this.flashA = 0;
    this.shock = 0; this.shockR = 0;
    this.groundGlow = 0;
    if (m.space) {
      // Gone critical out in space: it floats free on the path it had.
      const q = m.space, ref = q.ref;
      this.freeAt(ref.x + q.x, ref.y + q.y, ref.vx + q.vx, ref.vy + q.vy, m.meta.name);
      this.ocean = null;
      return;
    }
    // Over open water it boils the sea off instead of digging into the ground.
    const oc = oceanOf(surfaceOf(this.body));
    const sea = oc ? oc.etaAt(wrapS(this.s, this.C), fx.game.sys.t) : null;
    this.ocean = sea && sea.wet && sea.eta > sea.bed + 0.05 ? oc : null;
    if (this.ocean) {
      this.dry = { s: wrapS(this.s, this.C), r: this.base, k: 0 };
      (this.ocean.dry || (this.ocean.dry = [])).push(this.dry);
      fx.toast('🌊 The sea boils away under the star');
    }
    this.seedFragments();
  }

  get colStart() { return this.expand + this.hold; }
  get colEnd() { return this.colStart + this.collapse; }

  /** Become a free point in space at (X, Y) moving at (vx, vy): no ground under it any more. */
  freeAt(X, Y, vx, vy, name) {
    this.anchor = {
      // (Its middle sits on this point's "ground", one radius east: the drawing frames stay well-formed.)
      id: 'core-ghost', name, kind: 'ghost', x: X - this.base, y: Y, vx, vy, radius: this.base, gm: 0,
      spin0: 0, spinRate: 0, tilt: 0, seed: 1, rev: 0, dents: [], relief: 0, craters: 0, color: '#ff8a40', alive: true,
    };
    this.body = this.anchor;
    this.C = TAU * this.base;
    this.s = 0; this.y = 0;
    this.frags = [];
  }

  /** How strongly it is pulsing (0…1): from late in the swell, through the hold, dying out as it collapses. */
  pulseEnv() {
    const a = this.age, ex = this.expand, cs = this.colStart;
    return smooth(ex * 0.8, ex, a) * (1 - smooth(cs, cs + this.collapse * 0.35, a));
  }

  growth() {
    const a = this.age, ex = this.expand, cs = this.colStart, ce = this.colEnd;
    let k;
    if (a < ex) k = 1 + (PEAK - 1) * smooth(0, 1, a / ex);
    else if (a < cs) k = PEAK;
    else if (a < ce) k = PEAK * (1 - smooth(0, 1, (a - cs) / this.collapse)) + 0.18;
    else return 0.18;
    // It breathes: in and out by a few per cent, a little lopsided (a fast rise, a slow fall).
    const ph = ((a - ex * 0.8) / this.period) % 1;
    const breath = Math.sin(TAU * ph + 0.6 * Math.sin(TAU * ph));
    return k * (1 + 0.04 * this.pulseEnv() * breath);
  }

  /** Each time it swells out, it throws off a shell of its outer layers. */
  stepShells(dt) {
    const a = this.age, env = this.pulseEnv();
    const ph = ((a - this.expand * 0.8) / this.period) % 1;
    if (env > 0.25 && this.lastPh < 0.22 && ph >= 0.22 && this.shells.length < 8) {
      this.shells.push({ t0: a, r0: this.radius * 1.01, v: this.radius * (0.22 + 0.1 * Math.random()) / Math.sqrt(this.period / 2.4), life: 6 * Math.sqrt(this.period / 2.4), seed: Math.random() * 1000, k: env });
      this.addWobble([Math.cos(Math.random() * TAU), Math.sin(Math.random() * TAU)], 0.03 * env, 0.6);
    }
    this.lastPh = ph;
    this.pulseK = env * Math.max(0, Math.sin(TAU * ph));
    for (const sh of this.shells) {
      const t = a - sh.t0;
      sh.r = sh.r0 + sh.v * t * (1 - 0.12 * t / sh.life); // slowed a little as it spreads
      sh.a = sh.k * Math.pow(Math.max(0, 1 - t / sh.life), 1.4) * smooth(0, 0.4, t);
    }
    this.shells = this.shells.filter((sh) => a - sh.t0 < sh.life);
  }

  // ---- the gas rings like a bubble where it is hit --------------------
  /** dir: [x, y] in the star's own frame (x to screen right, i.e. -s; y up). */
  addWobble(dir, A, q) {
    if (!(A > 0.004)) return;
    const l = Math.hypot(dir[0], dir[1]) || 1;
    const sz = Math.min(1, Math.max(q, 0) * 5);
    const w = { dir: [dir[0] / l, dir[1] / l], A: Math.min(A, 0.5), t0: this.age, om: TAU / (0.6 + 1.5 * sz), dm: 1.55 - 0.95 * sz, wd: clamp(0.3 + 1.3 * Math.sqrt(Math.max(q, 0)), 0.26, 1.15) };
    const en = (x) => x.A * Math.exp(-(this.age - x.t0) * x.dm);
    if (this.wob.length < WOB_N) { this.wob.push(w); return; }
    let k = 0, e0 = 1e9;
    for (let i = 0; i < this.wob.length; i++) { const e = en(this.wob[i]); if (e < e0) { e0 = e; k = i; } }
    if (en(w) >= e0) this.wob[k] = w;
  }

  /** The wobble at an angle around the star (for drawing its outline in 2D too). */
  wobbleAt(c, A, q) {
    this.addWobble([-dS(this.s, c.s, this.C), c.y - this.y], A, q);
  }

  /** Radius factor (1 + d) along a direction angle `ang` (screen frame), for the 2D overlays. */
  shape(ang) {
    let d = 0;
    const nx = Math.cos(ang), ny = Math.sin(ang);
    for (const w of this.wob) {
      const age = this.age - w.t0, env = Math.exp(-age * w.dm);
      const a = Math.acos(clamp(nx * w.dir[0] + ny * w.dir[1], -1, 1));
      const loc = Math.exp(-(a * a) / (w.wd * w.wd)) * Math.cos(w.om * age);
      const fr = a - age * 1.7;
      const rip = Math.exp(-(fr * fr) / (w.wd * w.wd * 0.7 + 0.05)) * Math.cos(w.om * age * 0.8 - a * 5) * smooth(0, 0.3, age);
      d -= w.A * env * (loc + 0.45 * rip);
    }
    return 1 + d;
  }

  // ---- glowing fragments thrown out at the start -----------------------
  seedFragments() {
    const g = gravity(this.body);
    for (let i = 0; i < 18; i++) {
      const a = rnd(0, TAU), dx = Math.cos(a), dy = Math.sin(a);
      const r = Math.max(this.base * 0.035, 0.22) * rnd(0.65, 1.45);
      const sp = rnd(25, 80), tg = rnd(18, 53) * (Math.random() < 0.5 ? -1 : 1);
      const s = this.s + dx * (this.base * 0.32 + r * 2), y = this.y + dy * (this.base * 0.32 + r * 2);
      this.frags.push({ s, y, vs: dx * sp - dy * tg * 0.5, vy: dy * sp + dx * tg * 0.5, r, hot: i % 3 === 0, hist: Array.from({ length: 7 }, () => [s, y]), g });
    }
  }

  stepFragments(dt) {
    const fade = 1 - this.age / Math.max(this.colStart, 1);
    const models = this.fx.game.models;
    for (const f of this.frags) {
      if (f.dead) continue;
      f.vy -= f.g * dt;
      f.s += f.vs * dt; f.y += f.vy * dt;
      f.hist.shift(); f.hist.push([f.s, f.y]);
      for (const t of models) {
        if (t.body !== this.body || t.frozen) continue;
        const c = centre(t);
        if (Math.hypot(dS(f.s, c.s, this.C), f.y - c.y) < Math.max(c.L / 2 + f.r, 0.8)) {
          const th = thOf(t);
          th.flux = Math.max(th.flux, 0.6);
          t.scorchUntil = this.age + 2.5;
          f.dead = true;
          break;
        }
      }
      const gr = this.fx.ground(this.body, f.s);
      if (!f.dead && f.y < gr) {
        f.dead = true;
        for (let k = 0; k < 8; k++) this.fx.em('ember', this.body, f.s, gr, rnd(-1, 1) * f.r * 8, rnd(0.3, 1) * f.r * 8, rnd(0.8, 2), f.r * 0.3, f.r * 0.1, { gr: 1, drag: 0.2 });
      }
      if (fade <= 0) f.dead = true;
    }
    this.frags = this.frags.filter((f) => !f.dead);
    this.fragFade = Math.max(0, fade);
  }

  // ---- what it does to the ground and the sea ---------------------------
  vaporize(dt) {
    if (this.ocean) {
      // The sea inside the star boils away (and comes back afterwards).
      this.dry.r = Math.max(this.radius * 1.4, this.base);
      this.dry.d = this.radius * 0.8; // it boils a hollow about as deep as it is big
      this.dry.k = Math.min(1, this.dry.k + dt * 3);
      const n = cnt(dt * 40 * smooth(0, 2, this.age) * (1 - smooth(this.colStart, this.colEnd, this.age)), 30);
      for (let i = 0; i < n; i++) {
        const side = Math.random() < 0.5 ? -1 : 1, x = this.s + side * this.radius * rnd(0.85, 1.4);
        const sea = this.ocean.etaAt(wrapS(x, this.C), this.fx.game.sys.t);
        if (!sea.wet) continue;
        const sz = Math.max(this.radius * 0.08, 0.5);
        this.fx.em('steam', this.body, x, sea.eta, side * sz * rnd(0, 1), sz * rnd(1, 3), rnd(3, 7), sz * 0.5, sz * rnd(2, 4), { drag: 0.4, rise: sz * 0.2 });
      }
      return;
    }
    // A growing bowl: the ground under the star is boiled away.
    const b = this.body;
    if (!this.dent) {
      const oc = oceanOf(surfaceOf(b));
      if (oc) { this.dry = { s: wrapS(this.s, this.C), r: 1, k: 1 }; this.ocean = null; this.pitSea = oc; (oc.dry || (oc.dry = [])).push(this.dry); }
      this.dent = { s: this.s, r: 1e-3, d: 1e-3 };
      b.dents = b.dents || [];
      b.dents.push(this.dent);
      if (b.dents.length > 40) b.dents.shift();
    }
    this.vapMax = Math.max(this.vapMax, this.radius * 0.97);
    const old = this.vapR;
    this.vapR += (this.vapMax - this.vapR) * (1 - Math.exp(-dt * 7));
    this.dent.r = Math.max(Math.min(this.vapR, b.radius * 0.6), 1e-3);
    this.dent.d = this.dent.r * 0.55;
    if (this.dry) this.dry.r = this.dent.r * 1.3;
    // What stands there sinks with the ground as it boils away (as in Globe Playground: it is not dropped into the hole).
    const surf = surfaceOf(b), R = b.radius;
    for (const m of this.fx.game.models) {
      if (m.body !== b || m.held || m.frozen || m.vy < -15) continue;
      if (Math.abs(dS(this.s, m.s, this.C)) > this.dent.r * 2.3) continue;
      const w = m.dims().w;
      const bed = Math.max(...[-w / 2, 0, w / 2].map((o) => surf.heightAt(wrapS(m.s + o, this.C) / R, Math.max(0.6, w / 8))));
      if (m.y > bed && m.y - bed < this.dent.d * 0.6 + 2) { m.y = bed; m.vy = 0; m.grounded = true; }
    }
    // The sea's coastal tables were built from the old ground.
    this.dentT -= dt;
    if (this.vapR - old > 1e-3 && this.dentT <= 0) {
      this.dentT = 0.5;
      const oc = oceanOf(surfaceOf(b));
      if (oc) { oc.chunks.clear(); oc.sim = null; }
    }
  }

  // ---- heating, swallowing and plasma jets ------------------------------
  burnTargets(dt) {
    const r = this.radius, fx = this.fx;
    let budget = 56;
    const jetsOn = this.age < this.colStart;
    for (const t of fx.game.models) {
      if (t.body !== this.body || t.frozen) continue;
      const c = centre(t), tr = c.L / 2;
      const ds = dS(this.s, c.s, this.C), dy = c.y - this.y;
      const d = Math.hypot(ds, dy);
      const reach = Math.max(r * 0.5, tr * 8), gap = d - r - tr;
      // Closing speed between the model and the star's skin.
      let vc = 0;
      if (t._stEv === this && dt > 0 && this.age - t._stAge < 0.25) vc = (t._stGap - gap) / dt;
      t._stEv = this; t._stGap = gap; t._stAge = this.age;
      const touching = gap < tr * 0.25;
      const dir = [-ds / (d || 1), dy / (d || 1)]; // star → model, screen frame
      if (touching && !t._stTouch && this.age > 0.05 && this.age - (t._stHit ?? -9) > 0.35) { t._stHit = this.age; this.contact(t, c, tr, vc, dir); }
      if (touching) t._stTouch = true; else if (gap > tr * 0.8) t._stTouch = false;
      const prox = smooth(0, 1, (r * 1.3 + tr - d) / (r * 0.3 + tr + 1e-9));
      const jet = jetsOn && gap < reach ? smooth(reach, 0, Math.max(gap, 0)) : 0;
      const ins = clamp((r - tr * 0.3 - d) / (tr * 2 + 1e-9), 0, 1);
      if (prox <= 0 && jet <= 0.01 && ins <= 0) continue;
      const th = thOf(t);
      th.ev = this;
      th.flux = Math.max(th.flux, Math.max(prox * 0.55, jet * 0.7) + ins * 1.5);
      th.prox = Math.max(th.prox, prox);
      th.ins = Math.max(th.ins, ins);
      // Away from the star, in (s, y): the flames stream off that way.
      th.aw = [ds / (d || 1), dy / (d || 1)];
      dmgOf(t);
      // Swallowed: drawn inward, its speed dragged away by the plasma (one held in your hand stays put).
      if (ins > 0 && dt > 0 && !t.held) {
        const pull = (0.35 + 0.45 * ins) * ins;
        t.vs += -Math.sign(ds) * pull * Math.abs(ds) * dt;
        t.vs *= Math.exp(-1.7 * ins * dt);
        t.vy *= Math.exp(-0.8 * ins * dt);
      }
      // The star shudders softly while it digests something.
      if (ins > 0.2 && th.skin > 0.3) {
        th.pulse -= dt;
        if (th.pulse <= 0) { th.pulse = 0.4 + Math.random() * 0.25; const q = tr / Math.max(r, 1e-12); this.addWobble(dir, Math.min(0.12, 0.05 * Math.pow(Math.max(q, 1e-6), 0.4)), q * 0.5); }
      }
      if (budget <= 0) continue;
      // Plasma and hot gas erupting from the star's skin straight at the model, in pulsing bursts.
      if (jet > 0.02 && ins <= 0) {
        const pulse = 0.5 + 0.5 * Math.max(0, Math.sin(this.age * 9 + tr * 100));
        const n = cnt(jet * pulse * 320 * dt, budget); budget -= n;
        const Lj = Math.max(tr * 1.4, r * 0.03);
        const ps = Math.min(Math.max(tr * 0.35, r * 0.01), r * 0.12);
        for (let k = 0; k < n; k++) {
          const r0 = r * rnd(0.93, 1), off = rnd(-1, 1) * Lj;
          const ox = this.s + th.aw[0] * r0 - th.aw[1] * off, oy = this.y + th.aw[1] * r0 + th.aw[0] * off;
          const tx = c.s + rnd(-1, 1) * tr * 0.7, ty = c.y + rnd(-1, 1) * tr * 0.7;
          let vx = dS(ox, tx, this.C), vy = ty - oy;
          const d0 = Math.hypot(vx, vy) || 1; vx /= d0; vy /= d0;
          const kk = Math.random(), sp0 = Math.max(d0 / rnd(0.35, 0.7), tr * 3);
          if (kk < 0.55) fx.em('plasma', this.body, ox, oy, vx * sp0, vy * sp0, Math.min(1.2, (d0 / sp0) * rnd(0.9, 1.1)), ps * 0.6, ps * rnd(0.9, 1.5));
          else if (kk < 0.8) { const sp = sp0 * 0.55; fx.em('fire', this.body, ox, oy, vx * sp, vy * sp, Math.min(2.2, (d0 / sp) * 1.2), ps * 1.2, ps * rnd(3, 5.5)); }
          else { const sp = sp0 * rnd(0.5, 1.2); fx.em('ember', this.body, ox, oy, vx * sp, vy * sp, rnd(0.6, 1.8), ps * 0.35, ps * 0.15); }
        }
      }
      // Engulfed: what the plasma strips off streams inward, spiralling into the core.
      if (ins > 0 && budget > 0) {
        const n = cnt(ins * (120 + 260 * th.skin) * dt, budget); budget -= n;
        const ps = Math.min(Math.max(tr * 0.35, r * 0.01), r * 0.12);
        for (let k = 0; k < n; k++) {
          const a = rnd(0, TAU), ox = c.s + Math.cos(a) * tr * rnd(0.3, 1.1), oy = c.y + Math.sin(a) * tr * rnd(0.3, 1.1);
          const sp = tr * rnd(3, 9), sw = tr * rnd(1, 5);
          const vx = -th.aw[0] * sp - th.aw[1] * sw, vy = -th.aw[1] * sp + th.aw[0] * sw;
          if (Math.random() < 0.6) fx.em('plasma', this.body, ox, oy, vx, vy, rnd(0.4, 1), ps * 0.7, ps * 1.6);
          else fx.em('fire', this.body, ox, oy, vx, vy, rnd(0.6, 1.4), ps * 1.4, ps * rnd(3, 5));
        }
      }
    }
  }

  /** A model meets the star's skin: the gas is dented and rings; plasma splashes out of the entry point. */
  contact(t, c, tr, vc, dir) {
    const r = this.radius;
    const q = tr / Math.max(r, 1e-12), vcn = Math.min(3, Math.max(0, vc) / Math.max(0.12 * r, 1e-9));
    const A = Math.max(0.015, Math.min(0.5, 0.5 * Math.pow(Math.max(q, 1e-6), 0.55) * (0.35 + 0.5 * vcn)));
    this.addWobble(dir, A, q);
    const fx = this.fx;
    const ps = Math.min(Math.max(tr * 0.5, r * 0.01), Math.max(r * 0.18, 1e-9));
    const bs = this.s - dir[0] * r * 0.99, by = this.y + dir[1] * r * 0.99; // (dir is screen frame: x = -s)
    const n = Math.min(150, Math.round(24 + 130 * Math.min(1, A * 2.4)));
    const ax = -dir[0], ay = dir[1]; // outward, in (s, y)
    for (let k = 0; k < n; k++) {
      const spr = rnd(-0.7, 0.7);
      let vx = ax - ay * spr, vy = ay + ax * spr;
      const l = Math.hypot(vx, vy); vx /= l; vy /= l;
      const off = rnd(-1.2, 1.2) * tr;
      const ox = bs - ay * off, oy = by + ax * off;
      const spd = tr * rnd(3, 10) + r * rnd(0.02, 0.08) * (0.4 + A * 3);
      const kk = Math.random();
      if (kk < 0.5) fx.em('plasma', this.body, ox, oy, vx * spd, vy * spd, rnd(0.5, 1.4), ps * 0.8, ps * rnd(1.8, 3), { drag: 0.6 });
      else if (kk < 0.8) fx.em('fire', this.body, ox, oy, vx * spd, vy * spd, rnd(0.9, 2.2), ps * 1.2, ps * rnd(3.5, 6), { drag: 0.5 });
      else fx.em('ember', this.body, ox, oy, vx * spd, vy * spd, rnd(1, 2.6), ps * 0.3, ps * 0.12, { drag: 0.2, gr: 1 });
    }
  }

  /** Its middle in world coordinates. */
  centreWorld() {
    const b = this.body, sys = this.fx.game.sys, R = b.radius;
    const th = this.s / R + sys.planarAngle(b), r = R + this.y;
    return [b.x + r * Math.cos(th), b.y + r * Math.sin(th)];
  }

  /** A world swallowed whole boils away into the star. */
  swallow(b) {
    const g = this.fx.game, sys = g.sys;
    const [X, Y] = this.centreWorld();
    this.addWobble([Math.cos(Math.atan2(b.y - Y, b.x - X)), Math.sin(Math.atan2(b.y - Y, b.x - X))], 0.06, b.radius / this.radius);
    if (b === this.body) {
      // Its own world is gone: the star stays where it was, drifting on as it did.
      this.anchor = {
        id: `${b.id}-ghost`, name: b.name, kind: b.kind, x: b.x, y: b.y, vx: b.vx, vy: b.vy, radius: b.radius, gm: 0,
        spin0: sys.planarAngle(b), spinRate: 0, tilt: 0, seed: b.seed, rev: 0, dents: [], relief: b.relief, craters: b.craters, color: b.color, alive: true,
      };
      this.body = this.anchor;
      this.frags = [];
      this.groundGlow = 0;
      if (this.dry) { this.dry.fade = true; this.dry = null; }
      this.ocean = null; this.pitSea = null; this.dent = null;
    }
    // A last burst of glowing rock vapour where it was.
    const R = this.body.radius, ref = this.body;
    const ph = Math.atan2(b.y - ref.y, b.x - ref.x) - sys.planarAngle(ref);
    const s = ph * R, y = Math.hypot(b.x - ref.x, b.y - ref.y) - R;
    const sz = b.radius;
    for (let k = 0; k < 70; k++) {
      const a = rnd(0, TAU), sp = sz * rnd(0.4, 1.6);
      this.fx.em(k % 3 ? 'plasma' : 'fire', ref, s + Math.cos(a) * sz * 0.5, y + Math.sin(a) * sz * 0.5, Math.cos(a) * sp, Math.sin(a) * sp, rnd(1.2, 3), sz * 0.25, sz * rnd(0.8, 1.6), { drag: 0.5 });
    }
    // Models standing on it go with it; one floating on the core's own frame is set free.
    for (const m of g.models) if (m.body === b && !m.space && m.meta.proc === 'core') frameToSpace(m, sys);
    g.removeBody(b);
    this.fx.toast(`☄️ ${b.name} boiled away inside the stellar core`);
    sound.vaporize(this.fx.nearOf(X, Y, this.radius));
  }

  step(dt) {
    if (this.done) return;
    const sys = this.fx.game.sys;
    if (this.anchor) {
      // A free point (its world gone, or born in space): it falls on under everything's gravity.
      const h = sys.t - this.lastT;
      if (h > 0) driftAnchor(this.anchor, sys, h);
    } else if (!sys.bodies.includes(this.body)) { this.end(true); return; }
    this.lastT = sys.t;
    this.age += dt;
    this.wob = this.wob.filter((w) => w.A * Math.exp(-(this.age - w.t0) * w.dm) > 0.003);
    this.radius = this.base * this.growth();
    this.stepShells(dt);
    if (!this.anchor) {
      this.stepFragments(dt);
      this.vaporize(dt);
      this.burnTargets(dt);
    }
    if (this.age < this.colEnd) {
      const [X, Y] = this.centreWorld();
      stellarHeat(sys, X, Y, this.radius, dt, (b) => this.swallow(b));
      stellarFeed(this.fx, X, Y, this.radius, dt);
    }
    const a = this.age, cs = this.colStart, ce = this.colEnd;
    this.groundGlow = this.anchor ? 0 : smooth(0, 0.6, a) * (1 - smooth(cs, ce, a)) * (0.8 + 0.2 * Math.sin(a * 7));
    if (a >= cs) {
      const p = clamp((a - cs) / this.collapse, 0, 1);
      this.shockR = this.base * PEAK * (0.12 + 1.65 * p);
      this.shock = 0.8 * (1 - p);
      const fa = a - ce;
      this.flashA = fa >= 0 && fa < 0.16 ? 0.72 * (1 - fa / 0.16) : 0;
    } else this.shock = 0;
    if (a >= ce + this.boom) this.end();
  }

  end(quiet = false) {
    this.done = true;
    this.flashA = 0;
    if (this.dry) this.dry.fade = true; // the sea flows back in
    if (!quiet) this.fx.toast('💥 Stellar collapse complete.');
  }
}
