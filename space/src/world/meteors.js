// Solar Sandbox: Space — meteor showers thrown up by big impacts.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// A hard hit (a rock or meteorite thrown in at hundreds of m/s, anything at
// km/s, an asteroid crashing into a world) blasts a cloud of rock out of the
// crater: tens to hundreds of thousands of pieces, each followed on its own
// path. What they do is physics, not a canned effect:
//
// - Launch: crater-ejecta scaling (Housen & Holsapple): the slowest pieces
//   leave at about √(g·Rc) from the rim, the fastest at up to ~0.6 of the
//   impact speed from near the middle, with mass falling off as v^(−3μ),
//   μ = 0.55, at 45° (fast jets flatter). The fastest pieces of a km/s
//   impact are shock-melted and leave glowing, many as millimetre droplets.
// - Flight: the world's gravity (1/r², so the fastest go round the world or
//   escape), quadratic air drag on each piece (Cd ≈ 1, rock 2600 kg/m³).
// - Re-entry: a piece heats toward the lower of its radiative balance,
//   (ρv³/k)^¼, and the air's stagnation temperature, 250 K + v²/2cp. Above
//   1700 K it ablates (Q* = 8 MJ/kg) and small ones burn up as meteors. In
//   vacuum they only cool by radiating. So on the Moon nothing glows on the way
//   down, and in thick air small pieces stop high up and drift.
// - Landing: each piece carries its share of the ejected mass. What comes
//   down is tallied along the ground (per m², spread round the ring it falls
//   on), and that rain of rock and heat scorches the ground, lights fires
//   where there is oxygen, digs secondary craters for big chunks, and batters,
//   heats, burns and shatters models and the astronaut it falls on.
//
// Pieces live in their world's turning frame, as (x, y) from its centre: the
// surface point s (m) at height a (m) is (R + a)(cos s/R, sin s/R).

import { clamp, TAU } from '../core/units.js';
import { surfaceOf } from '../physics/explorer.js';
import { airDensity, hasSolidSurface } from './terrain.js';
import { oceanOf } from './ocean.js';
import { addCrater, impactSize } from './impacts.js';
import { STR, dmgOf, thOf, dS, airRel } from './damage.js';

export const MAXP = 200000; // pieces in flight at once, all showers together
const RHO_P = 2600; // kg/m³, rock
const K_RAD = 1.8e-6; // T_eq = (ρ v³ / K_RAD)^¼ for a small piece
const QSTAR = 8e6; // J/kg to ablate rock
const CP = 1000; // J/(kg K)
const MU = 0.55;
const NB = 4096; // ground bins per shower
const FLUSH = 0.2; // s of game time between tallies of what came down
const rnd = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const oxygen = (b) => (b.look || b.id) === 'earth';
const wrapS = (s, C) => ((s % C) + C) % C;

/** One impact's cloud of pieces. */
class Cloud {
  constructor(body, cap, o) {
    this.body = body;
    this.cap = cap;
    this.n = 0;
    this.live = 0;
    this.X = new Float64Array(cap); this.Y = new Float64Array(cap);
    this.VX = new Float64Array(cap); this.VY = new Float64Array(cap);
    this.D = new Float32Array(cap); this.D0 = new Float32Array(cap);
    this.T = new Float32Array(cap); this.M = new Float32Array(cap);
    this.A = new Uint8Array(cap); // 1 = flying
    this.s0 = o.s;
    this.Rc = o.Rc;
    this.Df = o.Df;
    this.name = o.name;
    const R = body.radius, C = TAU * R;
    // Ground and air lookups for the stretch of ground it can reach.
    this.span = Math.min(C / 2, Math.max(4 * o.Rc, 1.3 * o.reach + 2 * o.Rc, 50));
    this.bw = (2 * this.span) / NB;
    this.gnd = new Float32Array(NB + 1).fill(NaN);
    this.depP = new Float64Array(NB); // momentum that came down (kg m/s) per bin, since the last tally
    this.depQ = new Float64Array(NB); // heat (J)
    this.sumQ = new Float64Array(NB); // heat over the whole shower
    this.mark = new Uint8Array(NB); // 1 scorched, 2 burning
    this.age = 0;
    this.burned = 0; this.escaped = 0; this.landed = 0;
    this.craters = 4;
    const at = body.atmo;
    this.air = !!at && airDensity(body, 0) > 1e-6;
    this.airTop = this.air ? Math.min(at.H * 18, 400e3) : 0;
    if (this.air) {
      this.rho = new Float32Array(513);
      for (let i = 0; i <= 512; i++) this.rho[i] = airDensity(body, (i / 512) * this.airTop);
    }
    const surf = surfaceOf(body);
    this.surf = surf;
    this.sea = !!(surf.sea && oceanOf(surf));
    this.hTop = (surf.relief || 0) * 3.5 + 200; // nothing on the ground stands above this
  }

  /** Ground height (m above sea level) at s, from the cached strip. */
  ground(s) {
    const R = this.body.radius, C = TAU * R;
    const u = (dS(this.s0, s, C) + this.span) / this.bw;
    if (!(u >= 0 && u < NB)) return this.surf.heightAt(wrapS(s, C) / R, Math.max(2, this.bw));
    const i = u | 0, f = u - i;
    let a = this.gnd[i], b = this.gnd[i + 1];
    if (a !== a) a = this.gnd[i] = this.surf.heightAt(wrapS(this.s0 - this.span + i * this.bw, C) / R, Math.max(2, this.bw / 2));
    if (b !== b) b = this.gnd[i + 1] = this.surf.heightAt(wrapS(this.s0 - this.span + (i + 1) * this.bw, C) / R, Math.max(2, this.bw / 2));
    return a + (b - a) * f;
  }

  bin(s) {
    const u = (dS(this.s0, s, TAU * this.body.radius) + this.span) / this.bw;
    return u >= 0 && u < NB ? u | 0 : -1;
  }

  binS(k) { return this.s0 - this.span + (k + 0.5) * this.bw; }

  /**
   * m² of ground that one bin stands for: the ring round the crater it falls
   * on (both sides of the slice), which shrinks again toward the far side of
   * the world, where a global shower focuses.
   */
  binArea(k) {
    const R = this.body.radius;
    const x = Math.abs(dS(this.s0, this.binS(k), TAU * R));
    return this.bw * Math.PI * Math.max(R * Math.sin(Math.min(x / R, Math.PI)), this.Rc, this.bw);
  }
}

export class Meteors {
  /** game: needs .models, .sys, .explorer, .impactFx, .modelFx, .emit(). */
  constructor(game) {
    this.game = game;
    this.clouds = [];
    this.fires = [];
    this.clock = 0;
    this.nextFlush = FLUSH;
    this.quality = 1; // lowered if stepping gets slow
    this.cost = 0; // ms per frame (smoothed)
    this.simDt = 0; // game time stepped last frame
    this.hitSaid = new WeakSet();
  }

  get count() { let n = 0; for (const c of this.clouds) n += c.live; return n; }
  get busy() { return this.clouds.length > 0 || this.fires.length > 0; }

  /**
   * Throw up a cloud. o = { body, s, y (ground there), vi (impact speed),
   * E (J), Df (crater diameter), L (impactor size), name, kg (TNT) }.
   * Returns the number of pieces launched.
   */
  launch(o) {
    const b = o.body;
    if (!hasSolidSurface(b)) return 0;
    const R = b.radius, gm = b.gm, g = gm / (R * R);
    const vesc = Math.sqrt((2 * gm) / R);
    const Rc = Math.max(0.5, Math.min(o.Df / 2, R * 0.2));
    const vmin = Math.max(0.6 * Math.sqrt(g * Rc), 1);
    const vmax = Math.max(vmin * 1.5, Math.min(0.6 * o.vi, 1.25 * vesc, 30e3));
    const kg = Math.max(1, o.kg || o.E / 4.184e6);
    let N = Math.round(2000 * Math.pow(Math.log10(kg) + 1, 1.6) * this.quality);
    const room = MAXP - this.count;
    N = Math.min(N, room, MAXP);
    if (N < 200) {
      // Make room: drop the oldest shower.
      if (this.clouds.length) { this.clouds.shift(); N = Math.min(Math.round(2000 * Math.pow(Math.log10(kg) + 1, 1.6) * this.quality), MAXP - this.count); }
      if (N < 200) return 0;
    }
    // Ejected mass: about the crater's bowl of rock (paraboloid, depth D/5), within reason.
    const Df = Math.min(o.Df, R * 0.4);
    const Mej = clamp(RHO_P * 0.08 * Df * Df * Df, 1, 1e22);
    const lr = Math.log(vmax / vmin);
    // Reach on a flat world for the fastest (more if it can go round).
    const reach = vmax >= 0.95 * Math.sqrt(gm / R) ? Math.PI * R : Math.min(Math.PI * R, (vmax * vmax) / g);
    const c = new Cloud(b, N, { s: o.s, Rc, Df: o.Df, reach, name: o.name });
    // A crater many scale heights wide blows a hole through the air: what
    // flies up through it meets no air until the hole closes (minutes).
    c.hole = c.air && Df > 2 * b.atmo.H;
    const dhi0 = clamp(0.1 * Math.max(Rc, o.L || 0), 0.003, 50);
    const hot0 = clamp((o.vi - 1500) / 5000, 0, 1); // how much of it the impact itself shock-melted (km/s impacts)
    for (let i = 0; i < N; i++) {
      // Speeds sampled evenly in log v; each piece carries the mass the real spread puts there.
      const u = (i + Math.random()) / N;
      const v = vmin * Math.exp(u * lr) * rnd(0.92, 1.08);
      const w = 3 * MU * Math.pow(v / vmin, -3 * MU) * lr;
      const f = Math.log(v / vmin) / lr;
      const side = Math.random() < 0.5 ? -1 : 1;
      const rl = Rc * clamp(Math.pow(vmin / v, 1 / MU), 0.03, 1) * rnd(0.7, 1);
      const el = ((45 - 20 * f + rnd(-15, 15)) * Math.PI) / 180;
      let d = Math.max(3e-4, dhi0 * Math.pow(vmin / v, 0.35) * Math.exp(rnd(Math.log(1 / 20), 0)));
      // Much of the fastest material of a km/s impact is melt, frozen into
      // droplets (spherules, 0.2–4 mm): they light up the sky coming back in.
      const melt = Math.random() < 0.75 * hot0 * smooth(0.25, 0.8, f);
      if (melt) d = Math.exp(rnd(Math.log(2e-4), Math.log(4e-3)));
      const s = o.s + side * rl;
      const a = Math.max(o.y, c.ground(s)) + Math.min(d, 1) + 0.05;
      const ph = s / R, cs = Math.cos(ph), sn = Math.sin(ph);
      const vs = side * v * Math.cos(el), vy = v * Math.sin(el);
      c.X[i] = (R + a) * cs; c.Y[i] = (R + a) * sn;
      c.VX[i] = -sn * vs + cs * vy; c.VY[i] = cs * vs + sn * vy;
      c.D[i] = c.D0[i] = d;
      c.T[i] = 280 + 1900 * Math.max(smooth(1200, 4000, v), hot0 * smooth(0.2, 1, f)) * rnd(0.75, 1.1);
      c.M[i] = (Mej * w) / N;
      c.A[i] = 1;
    }
    c.n = c.live = N;
    this.clouds.push(c);
    const hot = hot0 > 0.1 || vmax > 2500; // melted, or fast enough to glow coming back in
    this.toast(`☄️ ${N.toLocaleString('en-US')} pieces of rock thrown into the sky by ${o.name}: ${hot ? 'a meteor shower is coming down' : 'they will rain down around the crater'}`);
    return N;
  }

  toast(text) { try { this.game.emit('toast', { text }); } catch { /* no UI */ } }

  /** A crater was dug: the cached ground for that world is out of date. */
  invalidate(body) { for (const c of this.clouds) if (c.body === body) c.gnd.fill(NaN); }

  clear() { this.clouds = []; this.fires = []; }

  /** simDt: game time to step (s); realDt: wall-clock time (for fires and puffs). */
  step(simDt, realDt) {
    const t0 = performance.now();
    const sys = this.game.sys;
    this.clouds = this.clouds.filter((c) => sys.bodies.includes(c.body));
    this.simDt = simDt;
    if (simDt > 0 && this.clouds.length) {
      this.budget = 90; // landing puffs this frame
      for (const c of this.clouds) this.stepCloud(c, simDt);
      this.clock += simDt;
      if (this.clock >= this.nextFlush) { this.nextFlush = this.clock + FLUSH; for (const c of this.clouds) this.flush(c); }
      for (const c of this.clouds) if (c.live === 0) this.flush(c);
      const done = this.clouds.filter((c) => c.live === 0);
      for (const c of done) this.ended(c);
      if (done.length) this.clouds = this.clouds.filter((c) => c.live > 0);
    }
    this.stepFires(realDt);
    const ms = performance.now() - t0;
    this.cost = this.cost * 0.9 + ms * 0.1;
    // Keep the frame rate: big showers get fewer pieces on a slow phone, and
    // one that is already flying is thinned out (the pieces left carry the
    // mass of those taken away, so what comes down stays the same).
    if (this.cost > 9) this.quality = Math.max(0.25, this.quality * 0.995);
    else if (this.cost < 4) this.quality = Math.min(1, this.quality * 1.002);
    if (this.cost > 16 && this.count > 30000) {
      const keep = 0.8;
      for (const c of this.clouds) {
        for (let i = 0; i < c.n; i++) {
          if (!c.A[i]) continue;
          if (Math.random() > keep) { c.A[i] = 0; c.live--; } else c.M[i] /= keep;
        }
      }
      this.cost = 10;
    }
  }

  stepCloud(c, dt) {
    const b = c.body, R = b.radius, GM = b.gm, C = TAU * R;
    // Steps short enough for the fastest flights and for landing on time.
    let vmax = 0;
    for (let i = 0; i < c.n; i += 97) if (c.A[i]) { const v = Math.abs(c.VX[i]) + Math.abs(c.VY[i]); if (v > vmax) vmax = v; }
    const hMax = Math.max(1 / 240, Math.min(5, (c.bw * 6) / Math.max(vmax, 1)));
    // At most ~300k piece-steps a frame over all showers, so a phone keeps up.
    const ns = clamp(Math.ceil(dt / hMax), 1, Math.max(1, Math.min(6, Math.floor(3e5 / Math.max(1, this.count)))));
    c.age += dt;
    const hole = c.hole && c.age < 600;
    const h = dt / ns;
    // What stands on the ground here: models and the astronaut.
    const boxes = [];
    let top = c.hTop;
    for (const m of this.game.models) {
      if (m.body !== b || m.held || m.frozen || m.hidden) continue;
      const dm = m.dims();
      boxes.push({ s: m.s, w2: dm.w / 2, y0: m.y, y1: m.y + dm.h });
      top = Math.max(top, m.y + dm.h);
    }
    const ex = this.game.explorer;
    if (ex && ex.home === b && ex.alive && !ex.held) {
      const es = ex.arcS(), ey = ex.heightAboveDatum();
      boxes.push({ s: es, w2: 0.5, y0: ey - 0.2, y1: ey + 1.9 });
      top = Math.max(top, ey + 2);
    }
    const { X, Y, VX, VY, D, D0, T, A } = c;
    const air = c.air, airTop = c.airTop, rho = c.rho, k512 = 512 / Math.max(airTop, 1);
    const rEsc = R * 4;
    const nb = boxes.length;
    for (let st = 0; st < ns; st++) {
      for (let i = 0; i < c.n; i++) {
        if (!A[i]) continue;
        let x = X[i], y = Y[i], vx = VX[i], vy = VY[i];
        const r2 = x * x + y * y, r = Math.sqrt(r2);
        const gk = (-GM / (r2 * r)) * h;
        vx += gk * x; vy += gk * y;
        const alt = r - R;
        let Ti = T[i];
        if (air && alt < airTop && !(hole && x * vx + y * vy > 0)) {
          const u = Math.max(0, alt) * k512, j = Math.min(511, u | 0), fr = u - j;
          const ra = rho[j] + (rho[j + 1] - rho[j]) * fr;
          const sp = Math.sqrt(vx * vx + vy * vy);
          const d = D[i];
          const kd = (0.75 * ra) / (RHO_P * d);
          const f = 1 / (1 + kd * sp * h);
          vx *= f; vy *= f;
          // Heating (or cooling) toward what the air does to it.
          const q = ra * sp * sp * sp;
          const Teq = Math.sqrt(Math.sqrt(q / K_RAD));
          const Tt = Math.max(250, Math.min(Teq, 250 + (sp * sp) / 2365));
          const tau = Math.min(30, Math.max(0.05, d * 200));
          Ti += (Tt - Ti) * (h < tau ? h / tau : 1);
          if (Ti > 1700) {
            const dd = ((0.125 * q) / (QSTAR * RHO_P)) * h * smooth(1700, 2300, Ti);
            if (d - dd < 0.15 * D0[i]) { A[i] = 0; c.live--; c.burned++; continue; }
            D[i] = d - dd;
          }
        } else if (Ti > 260) Ti += (250 - Ti) * Math.min(1, h / Math.min(600, Math.max(0.3, D[i] * 1000)));
        T[i] = Ti;
        x += vx * h; y += vy * h;
        X[i] = x; Y[i] = y; VX[i] = vx; VY[i] = vy;
        if (alt < top) {
          const rn = Math.sqrt(x * x + y * y), an = rn - R;
          if (an > top) continue;
          let s = Math.atan2(y, x) * R;
          if (s < 0) s += C;
          let hit = false;
          for (let k = 0; k < nb; k++) {
            const bx = boxes[k];
            let ds = s - bx.s;
            ds -= C * Math.round(ds / C);
            if (ds < bx.w2 && ds > -bx.w2 && an >= bx.y0 && an <= bx.y1) { hit = true; break; }
          }
          if (!hit) {
            const gh = c.ground(s);
            const lev = c.sea && gh < 0 ? 0 : gh;
            if (an > lev) continue;
            this.land(c, i, s, lev, c.sea && gh < 0);
          } else this.land(c, i, s, an, false);
        } else if (r > rEsc) { A[i] = 0; c.live--; c.escaped++; }
      }
    }
  }

  /** Piece i came down at s (onto the ground, the sea, or something standing there). */
  land(c, i, s, at, wet) {
    c.A[i] = 0; c.live--; c.landed++;
    const vx = c.VX[i], vy = c.VY[i];
    const sp = Math.sqrt(vx * vx + vy * vy);
    const Mi = c.M[i], Ti = c.T[i];
    const k = c.bin(s);
    if (k >= 0) {
      c.depP[k] += Mi * sp;
      const Q = Mi * CP * Math.max(0, Ti - 300) + 0.15 * Mi * sp * sp;
      c.depQ[k] += Q; c.sumQ[k] += Q;
    }
    const b = c.body;
    // Big chunks dig craters of their own.
    const d = c.D[i];
    if (!wet && c.craters > 0 && d > 0.3) {
      const mf = RHO_P * 0.5236 * d * d * d, Ef = 0.5 * mf * sp * sp;
      if (Ef > 4.184e8) {
        const g = b.gm / (b.radius * b.radius);
        const ph = impactSize(d, sp, g, RHO_P, 2500);
        if (ph.Df > Math.max(1, c.Df * 0.04)) { addCrater(b, c.surf, s, ph.Df, ph.dep); c.craters--; this.cratered = b; }
      }
    }
    // A puff, a spark or a hiss where it lands (a few per frame).
    if (this.budget > 0 && Math.random() < 0.35) {
      this.budget--;
      const fx = this.game.impactFx;
      if (!fx) return;
      const sz = Math.max(d * 8, c.bw * 0.6, 0.05);
      const side = vx * -Math.sin(s / b.radius) + vy * Math.cos(s / b.radius) > 0 ? 1 : -1;
      if (wet) fx.emit({ kind: Ti > 900 ? 'steam' : 'dust', body: b, s, y: at, vs: 0, vy: sz * 0.6, life: rnd(1, 3), s0: sz * 0.3, s1: sz * 1.5, drag: 1, buoy: 0, gr: 0, col: '#dfe7ee' });
      else if (Ti > 900) {
        fx.emit({ kind: 'spark', body: b, s, y: at + sz * 0.1, vs: side * sz * rnd(0.5, 2), vy: sz * rnd(1, 3), life: rnd(0.3, 0.8), s0: sz * 0.5, s1: sz * 0.1, drag: 1.5, buoy: 0, gr: 0, col: Ti > 1800 ? 'rgb(255,236,190)' : 'rgb(255,150,60)' });
        fx.emit({ kind: 'ember', body: b, s, y: at + sz * 0.05, vs: 0, vy: 0, life: rnd(2, 5), s0: sz * 0.25, s1: sz * 0.12, drag: 0, buoy: 0, gr: 0 });
      } else fx.emit({ kind: 'dust', body: b, s, y: at, vs: side * sz * rnd(0.2, 1), vy: sz * rnd(0.3, 1), life: rnd(1, 3), s0: sz * 0.3, s1: sz * rnd(1, 2), drag: 1, buoy: 0, gr: 0, col: '#9a8b78' });
    }
  }

  /** What came down since the last tally: batter, heat and burn what it fell on; scorch and set fire to the ground. */
  flush(c) {
    const b = c.body, R = b.radius, C = TAU * R;
    const game = this.game, fx = game.modelFx;
    if (this.cratered) { game.emit('crater', { body: this.cratered }); this.invalidate(this.cratered); this.cratered = null; }
    const oxy = oxygen(b) && airRel(b, 0) > 0.05;
    // The ground: scorch marks and fires where enough heat fell.
    for (let k = 0; k < NB; k++) {
      if (!c.sumQ[k] || c.mark[k] >= (oxy ? 2 : 1)) continue;
      const qa = c.sumQ[k] / c.binArea(k); // J/m²
      const s = c.binS(k);
      const gh = c.ground(s);
      if (c.sea && gh < 0) continue;
      if (c.mark[k] < 1 && qa > 1.5e5) {
        c.mark[k] = 1;
        if (fx) {
          fx.scorches.push({ body: b, s, r: c.bw * rnd(0.6, 1.1), age: 0, life: 420, meteor: true });
          const own = fx.scorches.filter((q) => q.meteor);
          if (own.length > 160) fx.scorches.splice(fx.scorches.indexOf(own[0]), 1);
        }
      }
      if (oxy && c.mark[k] < 2 && qa > 6e5) {
        c.mark[k] = 2;
        this.fires.push({ body: b, s, w: c.bw, age: 0, life: rnd(25, 70), acc: 0 });
        if (this.fires.length > 60) this.fires.shift();
      }
    }
    // Areal momentum and heat (per m²) at a spot, from the bins under a span.
    const under = (s, w2) => {
      let P = 0, Q = 0;
      const k0 = c.bin(s - w2), k1 = c.bin(s + w2);
      if (k0 < 0 && k1 < 0) return null;
      const a = Math.max(0, k0), z = k1 < 0 ? NB - 1 : k1;
      for (let k = a; k <= z; k++) {
        const lo = Math.max(s - w2, c.binS(k) - c.bw / 2), hi = Math.min(s + w2, c.binS(k) + c.bw / 2);
        const fr = Math.max(0, hi - lo) / (2 * w2);
        if (!fr || (!c.depP[k] && !c.depQ[k])) continue;
        const ar = c.binArea(k);
        P += (fr * c.depP[k]) / ar; Q += (fr * c.depQ[k]) / ar;
      }
      return { P, Q };
    };
    for (const m of [...game.models]) {
      if (m.body !== b || m.held || m.frozen || m.hidden || !game.models.includes(m)) continue;
      const dm = m.dims();
      const u = under(m.s, Math.max(dm.w / 2, 0.05));
      if (!u || (u.P <= 0 && u.Q <= 0)) continue;
      const Atop = dm.w * dm.d + 0.5 * dm.h * dm.d;
      // Battering: the rain of rock as a pressure over the tally (Pa), against the model's strength.
      const s = u.P / FLUSH / 1000 / STR[m.st ?? 1];
      const D = dmgOf(m);
      if (u.Q > 0) {
        // Heat into its outer layer (≈3 cm), as the thermal model's temperature (1 ≈ +1000 K).
        const th = thOf(m);
        const Aall = 2 * (dm.w * dm.h + dm.w * dm.d + dm.h * dm.d);
        const cap = Aall * 0.03 * Math.max(300, m.density) * CP * 1000;
        th.T = Math.min(1.6, th.T + (u.Q * Atop) / cap);
        D.burn = 1 - (1 - D.burn) * (1 - clamp(u.Q / 2e6, 0, 0.6));
        D.heat = Math.max(D.heat, clamp(u.Q / 1e6, 0, 0.9));
      }
      if (s >= 0.04 && fx) {
        const ev = { m, s, u: 30, kind: 'ejecta', o: { body: b, s: c.s0, y: m.y } };
        if (s >= 4 || fx.hurt(m, ev)) { fx.shatter(m, ev); continue; }
        const mass = m.mass;
        m.vs += (Math.sign(dS(c.s0, m.s, C)) * u.P * Atop * 0.3) / mass;
        m.angV += rnd(-0.5, 0.5) * Math.min(3, s);
        if (s > 0.3) m.grounded = false;
      }
      if ((s >= 0.1 || u.Q > 3e5) && !this.hitSaid.has(m)) {
        this.hitSaid.add(m);
        this.toast(`☄️ ${m.meta.name} is hit by falling meteorites · ${Math.max(0, Math.round((1 - D.t) * 100))}% intact`);
      }
    }
    // The astronaut.
    const ex = game.explorer;
    if (ex && ex.home === b && ex.alive && !ex.held) {
      const u = under(ex.arcS(), 0.5);
      if (u && (u.P > 0 || u.Q > 0)) {
        const dv = (u.P * 0.9) / 100; // 0.9 m² of astronaut, 100 kg with the suit
        if (dv > 25 || u.Q > 2.5e6) ex.die(dv > 25 ? 'Struck by a falling meteorite' : 'Burned by the meteor shower');
        else if (dv > 0.3 && fx) fx.pushAstronaut(Math.min(dv, 20), Math.sign(dS(c.s0, ex.arcS(), C)) || 1);
      }
    }
    c.depP.fill(0); c.depQ.fill(0);
  }

  ended(c) {
    const n = c.landed, burned = c.burned, gone = c.escaped;
    const bits = [`${n.toLocaleString('en-US')} came down`];
    if (burned > 50) bits.push(`${burned.toLocaleString('en-US')} burned up in the air`);
    if (gone > 50) bits.push(`${gone.toLocaleString('en-US')} escaped ${c.body.name}`);
    this.toast(`☄️ The meteor shower from ${c.name} is over: ${bits.join(', ')}`);
  }

  /** Ground fires lit by hot rock (where there is oxygen): flames and smoke for a while. */
  stepFires(dt) {
    if (!(dt > 0) || !this.fires.length) return;
    const fx = this.game.impactFx;
    let budget = 50;
    for (const f of this.fires) {
      f.age += dt;
      if (!fx) continue;
      const k = smooth(0, 2, f.age) * (1 - smooth(f.life * 0.6, f.life, f.age));
      f.acc += k * dt * 6;
      while (f.acc >= 1 && budget > 0) {
        f.acc -= 1; budget--;
        const sz = Math.max(0.6, f.w * 0.18);
        const s = f.s + rnd(-0.5, 0.5) * f.w;
        const R = f.body.radius;
        const gh = surfaceOf(f.body).heightAt(wrapS(s, TAU * R) / R, Math.max(2, f.w / 4));
        fx.emit({ kind: 'fire', body: f.body, s, y: gh, vs: rnd(-0.2, 0.2) * sz, vy: sz * rnd(0.6, 1.6), life: rnd(0.6, 1.4), s0: sz * 0.4, s1: sz * rnd(0.8, 1.3), drag: 0.3, buoy: 0, gr: 0, rise: sz * 2 });
        if (Math.random() < 0.4) fx.emit({ kind: 'smoke', body: f.body, s, y: gh + sz, vs: rnd(-0.3, 0.3) * sz, vy: sz * rnd(0.5, 1), life: rnd(5, 10), s0: sz * 0.6, s1: sz * rnd(2.5, 4), drag: 0.3, buoy: 0, gr: 0, rise: sz * 0.3, col: '#3e3833' });
      }
    }
    this.fires = this.fires.filter((f) => f.age < f.life && this.game.sys.bodies.includes(f.body));
  }
}
