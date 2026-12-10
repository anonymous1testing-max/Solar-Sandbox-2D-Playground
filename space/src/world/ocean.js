// Solar Sandbox: Space — oceans.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Seas on worlds with oceans, seen side-on.
//
// The sea surface is a sum of real ocean waves along the cross-section:
//  * a wind sea (Pierson–Moskowitz spectrum for the world's wind and
//    gravity), deep-water dispersion ω² = g k;
//  * swell rolling in toward every coast. Each swell crest travels at the
//    local phase speed from the full dispersion relation ω² = g k tanh(k d),
//    so it slows, shortens and grows over the shallows (shoaling, energy flux
//    conserved: A ∝ √(c_g0 / c_g)), turns peaky (Stokes second order), breaks
//    once it is 0.78 × the depth (H ≤ γ d) into a foaming bore, then runs up
//    the beach as swash. Steep cliffs reflect it (standing waves, spray);
//  * live ripples: a wave-equation simulation in a window that follows the
//    view, for splashes (astronaut, models) that spread out and bounce off
//    the shore;
//  * spray and foam droplets, thrown ballistically.
//
// Positions are body-fixed arc lengths s (m) along the cross-section
// (s = φ R), heights are metres above sea level (the mean radius R).

import { clamp, TAU } from '../core/units.js';

const CELL = 2; // m, coastal table resolution
const CHUNK = 2048; // cells per cached chunk (4 km)
const REACH = 3500; // m: swell looks this far for a shore
const EXT = Math.ceil(REACH / CELL);
const GAMMA = 0.78; // breaker index H/d
export const WATER_DENSITY = 1000;

const tables = new WeakMap();

/** The ocean of a Surface (null if the world has no sea). */
export function oceanOf(surface) {
  if (!surface || !surface.sea || !surface.solid) return null;
  let o = tables.get(surface);
  // The waves slider rebuilds the sea (the coastal tables depend on it).
  if (!o || o.stateKey !== `${surface.body.seaState}|${!!surface.body.atmo}`) {
    o = new Ocean(surface);
    o.stateKey = `${surface.body.seaState}|${!!surface.body.atmo}`;
    tables.set(surface, o);
  }
  return o;
}

/** Wavenumber for angular frequency w in depth d (Eckart, then one Newton step). */
export function waveNumber(w, d, g) {
  const k0 = (w * w) / g;
  if (!(d > 0)) return k0 * 50;
  if (k0 * d > 6) return k0;
  let k = k0 / Math.sqrt(Math.tanh(k0 * d));
  const th = Math.tanh(k * d);
  const f = g * k * th - w * w;
  const df = g * th + g * k * d * (1 - th * th);
  k -= f / df;
  return k;
}

/** Group speed of a wave of angular frequency w in depth d. */
export function groupSpeed(w, d, g) {
  const k = waveNumber(w, d, g);
  const c = w / k;
  const kd = k * d;
  return kd > 15 ? c / 2 : (c / 2) * (1 + (2 * kd) / Math.sinh(2 * kd));
}

function hash(i, seed) {
  let x = (i * 374761393 + seed * 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export class Ocean {
  constructor(surface) {
    this.s = surface;
    const b = surface.body;
    this.R = surface.R;
    this.g = b.gm / (this.R * this.R);
    this.circ = surface.circ;
    this.nCells = Math.max(16, Math.round(this.circ / CELL));
    this.cell = this.circ / this.nCells;
    this.chunks = new Map();
    this.seed = surface.seed;
    this.calm = 1; // 0…1: time warp fades the waves out
    const g = this.g;
    // Sea state (world editor "Waves"): 0 mirror calm, 1 a moderate sea, 3 a storm.
    const state = b.atmo ? clamp(b.seaState ?? 1, 0, 3) : 0;
    this.state = state;
    // Wind: wave height grows as U² (fully developed sea, Hs ≈ 0.21 U²/g).
    const U = 10 * Math.sqrt(state);
    this.wind = [];
    if (U > 0) {
      // Pierson–Moskowitz: S(ω) = α g² ω⁻⁵ exp(−1.25 (ωp/ω)⁴), ωp = 0.877 g/U.
      const wp = (0.877 * g) / U;
      const ws = [0.8, 0.95, 1.15, 1.45, 1.9, 2.6, 3.6, 5.2];
      for (let i = 0; i < ws.length; i++) {
        const w = wp * ws[i];
        const dw = wp * (i ? ws[i] - ws[i - 1] : 0.2) * 1.1;
        const S = (0.0081 * g * g) / w ** 5 * Math.exp(-1.25 * (wp / w) ** 4);
        const a = Math.sqrt(2 * S * dw) * 0.8;
        const k = (w * w) / g;
        // Mostly downwind; every third train crosses the other way.
        const dir = i % 3 === 2 ? -1 : 1;
        this.wind.push({ w, k, a: a * (dir < 0 ? 0.55 : 1), dir, ph: hash(i, this.seed) * TAU, lam: TAU / k });
      }
    }
    // Swell from distant storms, the same wavelengths on any world.
    this.swell = state > 0
      ? [{ lam: 170 * (0.7 + 0.3 * state), a: 0.8 * state }, { lam: 95, a: 0.45 * state }].map((c, j) => {
        const w = Math.sqrt((g * TAU) / c.lam);
        return { ...c, w, ph: hash(j + 40, this.seed) * TAU, cg0: g / (2 * w) };
      })
      : [];
    this.A0 = this.swell.reduce((a, c) => a + c.a, 0);
    // Live ripples and droplets.
    this.sim = null;
    this.drops = [];
    this.events = []; // delayed splash jets
  }

  wrapCell(i) { return ((i % this.nCells) + this.nCells) % this.nCells; }

  /** Cached coastal tables for the chunk holding cell i. */
  chunk(ci) {
    let c = this.chunks.get(ci);
    if (c) return c;
    if (this.chunks.size > 24) this.chunks.delete(this.chunks.keys().next().value);
    const s = this.s, g = this.g, cell = this.cell, N = CHUNK, M = N + 2 * EXT;
    const i0 = ci * N - EXT;
    const h = new Float64Array(M);
    for (let k = 0; k < M; k++) h[k] = s.heightAt(((i0 + k) * cell) / this.R, cell);
    const sw = this.swell;
    // Travel-time integrals ∫ ds / c(d) for each swell train.
    const inv = sw.map(() => new Float64Array(M));
    for (let j = 0; j < sw.length; j++) {
      let acc = 0;
      for (let k = 0; k < M; k++) {
        const d = Math.max(0.05, -h[k]);
        const kk = waveNumber(sw[j].w, d, g);
        acc += (cell * kk) / sw[j].w;
        inv[j][k] = acc;
      }
    }
    // Nearest shore on each side (index of the first land cell), within reach.
    const left = new Int32Array(M).fill(-1), right = new Int32Array(M).fill(-1);
    for (let k = 1; k < M; k++) left[k] = h[k - 1] >= 0 ? k - 1 : left[k - 1];
    for (let k = M - 2; k >= 0; k--) right[k] = h[k + 1] >= 0 ? k + 1 : right[k + 1];
    const out = {
      h: new Float32Array(N), d: new Float32Array(N),
      dist: [new Float32Array(N), new Float32Array(N)], // to the shore at lower / higher s
      tau: [sw.map(() => new Float32Array(N)), sw.map(() => new Float32Array(N))],
      amp: [sw.map(() => new Float32Array(N)), sw.map(() => new Float32Array(N))],
      brk: [new Float32Array(N), new Float32Array(N)],
      kr: [new Float32Array(N), new Float32Array(N)],
      // Land cells: swash from the nearest shore.
      run: new Float32Array(N), runSide: new Int8Array(N), runDist: new Float32Array(N),
    };
    const shoreSlope = (k, dir) => {
      // Rise of the land over 20 m inland from a shore cell.
      const n = Math.max(1, Math.round(20 / cell));
      const kk = clamp(k + dir * n, 0, M - 1);
      return Math.max(0, (h[kk] - Math.max(h[k], 0)) / (Math.abs(kk - k) * cell));
    };
    const Hs0 = 2 * this.A0;
    for (let n = 0; n < N; n++) {
      const k = n + EXT;
      out.h[n] = h[k];
      const d = Math.max(0, -h[k]);
      out.d[n] = d;
      if (h[k] >= 0) {
        // On land: how far from the sea, and which way it is.
        const kl = left[k] >= 0 ? k - left[k] : 1e9, kr = right[k] >= 0 ? right[k] - k : 1e9;
        // left[k] is the nearest land cell below k; the sea is beyond the land run.
        let best = Infinity, side = 0;
        for (let q = 1; q * cell < 250 && q < EXT; q++) {
          if (k - q >= 0 && h[k - q] < 0) { best = q * cell; side = -1; break; }
          if (k + q < M && h[k + q] < 0) { best = q * cell; side = 1; break; }
        }
        void kl; void kr;
        if (side && sw.length) {
          const slope = shoreSlope(k - side * Math.round(best / cell), -side);
          // Run-up on a beach (Hunt): R ≈ ξ H0, capped; cliffs barely see any.
          const L0 = (g * (TAU / sw[0].w) ** 2) / TAU;
          const xi = slope / Math.sqrt(Math.max(Hs0, 0.01) / L0);
          out.run[n] = clamp(xi * Hs0 * 0.9, 0, 1.4 * Hs0);
          out.runSide[n] = side;
          out.runDist[n] = best;
        }
        continue;
      }
      for (let side = 0; side < 2; side++) {
        const sh = side === 0 ? left[k] : right[k];
        if (sh < 0) { out.dist[side][n] = Infinity; continue; }
        const dist = Math.abs(k - sh) * cell;
        out.dist[side][n] = dist;
        if (dist > REACH) continue;
        const slope = shoreSlope(sh, side === 0 ? -1 : 1);
        // Reflection grows with the steepness of the shore (Iribarren number).
        out.kr[side][n] = clamp((slope - 0.12) / 0.6, 0, 0.85);
        let sumA = 0, sumRaw = 0;
        for (let j = 0; j < sw.length; j++) {
          out.tau[side][j][n] = Math.abs(inv[j][k] - inv[j][sh]);
          const ks = Math.sqrt(sw[j].cg0 / groupSpeed(sw[j].w, Math.max(d, 0.05), g));
          const a = sw[j].a * Math.min(ks, 3);
          out.amp[side][j][n] = a;
          sumRaw += a;
        }
        // Depth-limited breaking: H = 2ΣA ≤ γ d. The excess is the breaker.
        const cap = (GAMMA * d) / 2;
        if (sumRaw > cap) {
          for (let j = 0; j < sw.length; j++) out.amp[side][j][n] *= cap / sumRaw;
          sumA = cap;
          out.brk[side][n] = clamp((sumRaw - cap) / (cap + 0.1), 0, 1.5);
        } else sumA = sumRaw;
        void sumA;
      }
    }
    this.chunks.set(ci, out);
    return out;
  }

  /** Table lookup at arc position s: chunk and fractional index. */
  locate(s) {
    const u = s / this.cell;
    const i = Math.floor(u);
    const f = u - i;
    const iw = this.wrapCell(i);
    const ci = Math.floor(iw / CHUNK);
    return { c: this.chunk(ci), n: iw - ci * CHUNK, f, iw };
  }

  /** Sea-bed (or land) height at s, from the coastal tables (2 m cells). */
  bedAt(s) {
    const L = this.locate(s);
    const a = L.c.h[L.n];
    const L2 = L.n + 1 < CHUNK ? null : this.locate(s + this.cell);
    const b = L2 ? L2.c.h[L2.n] : L.c.h[L.n + 1];
    return a + (b - a) * L.f;
  }

  /**
   * The sea surface for the rest position s0 at time t (Gerstner form).
   * out: { x: horizontal displacement (m, +s), eta: height (m), foam 0…1,
   *        wet: water here at all, slope }. minLam drops waves shorter than
   * that (they would alias on screen).
   */
  wave(s0, t, out, minLam = 0) {
    const L = this.locate(s0);
    const c = L.c, n = L.n;
    const h = c.h[n];
    const calm = this.calm;
    let eta = 0, x = 0, foam = 0;
    if (h < 0) {
      const d = c.d[n];
      // Wind sea, smaller where it is too shallow for it (it broke further out).
      for (const w of this.wind) {
        if (w.lam < minLam) continue;
        const att = clamp(d / (0.35 * w.lam), 0, 1);
        if (att <= 0) continue;
        const th = w.dir * w.k * s0 - w.w * t + w.ph;
        const a = w.a * att * calm;
        const cs = Math.cos(th), sn = Math.sin(th);
        eta += a * cs;
        x -= w.dir * 0.6 * a * sn; // steepness Q ≈ 0.6: sharp crests
        foam += Math.max(0, cs - 0.9) * a * w.k * 20;
      }
      // Swell toward (and reflected from) each shore.
      for (let side = 0; side < 2; side++) {
        const dist = c.dist[side][n];
        if (!(dist < REACH)) continue;
        // Fades in over the last few km, so far out only the wind sea remains.
        const wgt = 1 - clamp((dist - 1500) / (REACH - 1500), 0, 1);
        if (wgt <= 0) continue;
        const toShore = side === 0 ? -1 : 1;
        const kr = c.kr[side][n];
        const brk = c.brk[side][n];
        for (let j = 0; j < this.swell.length; j++) {
          const sw = this.swell[j];
          if (sw.lam < minLam) continue;
          const a = c.amp[side][j][n] * wgt * calm;
          const tau = c.tau[side][j][n];
          const th = sw.w * (t + tau) + sw.ph + side * 1.7;
          const kk = waveNumber(sw.w, Math.max(d, 0.05), this.g);
          const kd = kk * Math.max(d, 0.05);
          // Stokes second order: peaked crests and flat troughs in shallow water.
          const sg = Math.tanh(kd);
          const s2 = Math.min(0.45, ((kk * a) / 4) * (3 - sg * sg) / (sg * sg * sg));
          const cs = Math.cos(th), sn = Math.sin(th);
          eta += a * (cs + s2 * Math.cos(2 * th));
          // Breaking bores lean toward the shore (steep front, long back).
          const lean = 0.5 + 0.7 * clamp(brk, 0, 1);
          x += toShore * lean * a * sn;
          eta += a * 0.35 * clamp(brk, 0, 1) * Math.sin(2 * th) * -1;
          if (brk > 0.05) foam = Math.max(foam, clamp(brk, 0, 1) * clamp(0.3 + cs, 0, 1));
          if (kr > 0.01) {
            const thr = sw.w * (t - tau) + sw.ph + side * 1.7;
            eta += a * kr * Math.cos(thr);
            x -= toShore * 0.4 * a * kr * Math.sin(thr);
          }
        }
      }
    }
    out.x = x;
    out.eta = eta + (this.sim ? this.sim.at(s0) : 0);
    out.foam = clamp(foam + (this.sim ? this.sim.foamAt(s0) : 0), 0, 1);
    out.bed = h;
    out.wet = h < 0;
    out.film = 0;
    if (this.dry && this.dry.length && out.wet) this.boiled(s0, h, t, out);
    // Swash on the beach: the bore runs up, then drains back.
    if (h >= 0 && c.run[n] > 0 && this.swell.length && calm > 0) {
      const sw = this.swell[0];
      const side = c.runSide[n];
      const th = sw.w * t + sw.ph + (side < 0 ? 1.7 : 0) - c.runDist[n] / Math.sqrt(this.g * 0.5) * sw.w * 0.25;
      const ph = ((th % TAU) + TAU) % TAU;
      const front = ph < Math.PI ? Math.sin(ph) ** 0.8 * c.run[n] * calm : 0;
      if (front > h) {
        out.film = Math.min(0.25, 0.12 + (front - h) * 0.3);
        out.eta = h + out.film;
        out.wet = true;
        out.foam = Math.max(out.foam, 0.6);
      }
    }
    return out;
  }

  /**
   * Boiled off by a star (Globe Playground's stellar core). Water can't stand
   * in walls: the sea sags into a smooth hollow under the star, as deep as
   * the star boils it away (z.d; the whole depth if not given), wider than
   * the star, its surface boiling and churned to foam, with a low swell of
   * displaced water round the rim. Only where the hollow reaches the sea bed
   * does the bed lie dry. Changes out.eta, out.wet and out.foam.
   */
  boiled(s0, h, t, out) {
    for (const z of this.dry) {
      let dist = Math.abs(s0 - z.s) % this.circ;
      if (dist > this.circ / 2) dist = this.circ - dist;
      const r = Math.max(z.r, 1e-6), rr = dist / r, k = clamp(z.k, 0, 1);
      if (rr > 2.1 || !(k > 0)) continue;
      const depth = Math.max(0, out.eta - h);
      const D = Math.min(depth, z.d ?? Infinity) * k;
      const W = 1.5; // the hollow is 1.5 star-radii (of z.r) across each way
      const f = rr < W ? 0.5 * (1 + Math.cos((Math.PI * rr) / W)) : 0;
      // Boiling: the surface heaves in churning bumps, fastest in the middle.
      const boil = f > 0 ? (0.6 * Math.sin(s0 / (r * 0.11) + t * 3.1 + z.s) + 0.4 * Math.sin(s0 / (r * 0.047) - t * 5.3)) * 0.035 * D * f : 0;
      const rim = 0.05 * D * Math.exp(-(((rr - 1.6) / 0.22) ** 2)); // displaced water heaped round it
      out.eta += -D * f + boil + rim;
      if (out.eta <= h + 0.05) { out.eta = h; out.wet = false; }
      out.foam = Math.max(out.foam, k * Math.max(0.85 * f, Math.exp(-(((rr - 1.45) / 0.18) ** 2))));
    }
  }

  /** Sea level at a point s (inverting the Gerstner shift once). */
  etaAt(s, t, out = {}) {
    this.wave(s, t, out);
    if (!out.wet) return out;
    const x = out.x;
    this.wave(s - x, t, out);
    return out;
  }

  /** Water velocity (m/s along +s, upward) at s and depth z below the surface. */
  flowAt(s, t, z = 0) {
    const a = {}, b = {};
    const dt = 0.05;
    this.wave(s, t - dt, a);
    this.wave(s, t + dt, b);
    if (!a.wet || !b.wet) return [0, 0];
    // Orbital motion dies away with depth (e^{-kz}, k of the dominant waves).
    const k = this.swell.length ? TAU / 60 : 0.1;
    const dec = Math.exp(-k * Math.max(0, z));
    return [((b.x - a.x) / (2 * dt)) * dec, ((b.eta - a.eta) / (2 * dt)) * dec];
  }

  /** Something hit the water at s: a crater, rings of waves and a crown of spray. */
  splash(s, size, speed, mass = 100) {
    const sim = this.ensureSim(s, Math.max(size, 0.5));
    const v = Math.abs(speed);
    // Cavity depth ~ the size, deeper for fast heavy impacts (energy ½ m v²).
    const E = 0.5 * mass * v * v;
    const depth = clamp(0.3 * size + 0.012 * Math.cbrt(E), 0.03, Math.min(60, 1.5 * size + 0.5));
    sim.poke(s, Math.max(size * 1.2, sim.dx * 2), -depth);
    // The crown: two curtains of water thrown up and out, then raining back.
    const n = Math.round(clamp(10 + Math.sqrt(E) / 3, 10, 260));
    const up = clamp(Math.sqrt(v) * 1.9 + 1, 1, 80);
    const rMax = clamp(0.04 * size + 0.02 * Math.cbrt(E) * 0.05, 0.03, 0.6);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const ang = (0.35 + 0.5 * Math.random()) * Math.PI / 2;
      const sp = up * (0.35 + 0.85 * Math.random());
      this.drop(s + side * size * (0.3 + 0.4 * Math.random()), 0.05, side * sp * Math.cos(ang), sp * Math.sin(ang), rMax * (0.25 + 0.75 * Math.random()));
    }
    // The cavity collapses and shoots up a jet (Worthington jet).
    if (v > 3) this.events.push({ at: Math.sqrt(depth / this.g) * 2.2, s, size, up: up * 1.3 });
  }

  drop(s, y, vs, vy, r) {
    if (this.drops.length > 900) this.drops.shift();
    this.drops.push({ s, y, vs, vy, r, age: 0 });
  }

  /** The live ripple window, kept around s with cells fine enough for `size`. */
  ensureSim(s, size = 1) {
    const dxWant = clamp(size / 6, 0.05, 8);
    let sim = this.sim;
    if (!sim || dxWant < sim.dx / 3 || dxWant > sim.dx * 3 || Math.abs(s - sim.c) > sim.dx * sim.N * 0.35) {
      const next = new Ripples(this, s, sim && Math.abs(dxWant - sim.dx) < sim.dx ? sim.dx : dxWant);
      if (sim) next.copyFrom(sim);
      this.sim = next;
      sim = next;
    }
    return sim;
  }

  /** Advance ripples, jets and droplets by dt seconds. focus: arc position to keep live. */
  tick(dt, t, focus, viewSpan) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    for (const e of this.events) e.at -= dt;
    for (const e of this.events.filter((q) => q.at <= 0)) {
      for (let i = 0; i < 14; i++) this.drop(e.s + (Math.random() - 0.5) * e.size * 0.3, 0.1, (Math.random() - 0.5) * e.up * 0.15, e.up * (0.6 + 0.5 * Math.random()), 0.03 + 0.05 * Math.random() * Math.min(4, e.size));
    }
    this.events = this.events.filter((q) => q.at > 0);
    if (this.sim) {
      if (focus !== undefined && Math.abs(focus - this.sim.c) > this.sim.dx * this.sim.N * 0.35 && viewSpan < this.sim.dx * this.sim.N * 2) this.ensureSim(focus, this.sim.dx * 6);
      this.sim.step(dt);
      if (this.sim.energy() < 1e-7 && !this.drops.length) this.sim = null;
    }
    // Droplets fly, then fall back in (making tiny rings) or land.
    const g = this.g;
    const o = {};
    for (const d of this.drops) {
      d.age += dt;
      d.vy -= g * dt;
      // Air drag on a droplet: small ones slow quickly.
      const k = 0.02 / Math.max(d.r, 0.005);
      d.vs /= 1 + k * Math.abs(d.vs) * dt * 0.05;
      d.s += d.vs * dt;
      d.y += d.vy * dt;
      if (d.vy < 0) {
        this.wave(d.s, t, o);
        const top = o.wet ? o.eta : o.bed;
        if (d.y <= top) {
          d.dead = true;
          if (o.wet && d.r > 0.03 && this.sim) this.sim.poke(d.s, Math.max(this.sim.dx, d.r * 2), -d.r * 0.3);
        }
      }
      if (d.age > 20) d.dead = true;
    }
    this.drops = this.drops.filter((d) => !d.dead);
  }
}

/**
 * Small-amplitude water waves in a window of N cells: ∂²η/∂t² = c² ∂²η/∂x²
 * with c² = g·min(depth, a few cells) (short waves feel no deeper water),
 * light damping, reflecting walls where the sea bed is dry.
 */
class Ripples {
  constructor(ocean, centre, dx) {
    this.o = ocean;
    this.N = 768;
    this.dx = dx;
    this.c = centre;
    this.s0 = centre - (this.N / 2) * dx;
    this.h = new Float32Array(this.N);
    this.v = new Float32Array(this.N);
    this.foam = new Float32Array(this.N);
    this.c2 = new Float32Array(this.N);
    this.dep = new Float32Array(this.N);
    const g = ocean.g;
    for (let i = 0; i < this.N; i++) {
      const bed = ocean.bedAt(this.s0 + i * dx);
      this.c2[i] = bed < 0 ? g * Math.min(-bed, 4 * dx) : 0;
      this.dep[i] = Math.max(0, -bed);
    }
  }

  copyFrom(old) {
    for (let i = 0; i < this.N; i++) {
      const s = this.s0 + i * this.dx;
      this.h[i] = old.at(s);
      this.foam[i] = old.foamAt(s);
    }
  }

  idx(s) { return (s - this.s0) / this.dx; }

  at(s) {
    const u = this.idx(s);
    const i = Math.floor(u);
    if (i < 0 || i >= this.N - 1) return 0;
    const f = u - i;
    return this.h[i] * (1 - f) + this.h[i + 1] * f;
  }

  foamAt(s) {
    const i = Math.round(this.idx(s));
    return i >= 0 && i < this.N ? this.foam[i] : 0;
  }

  poke(s, width, dh) {
    const u = this.idx(s), w = width / this.dx / 2;
    const i0 = Math.max(1, Math.floor(u - 3 * w)), i1 = Math.min(this.N - 2, Math.ceil(u + 3 * w));
    for (let i = i0; i <= i1; i++) {
      if (!this.c2[i]) continue;
      const q = (i - u) / Math.max(w, 0.5);
      // A crater can't go deeper than the sea bed.
      this.h[i] = Math.max(this.h[i] + dh * Math.exp(-q * q), -0.8 * this.dep[i]);
      this.foam[i] = Math.min(1, this.foam[i] + Math.min(1, Math.abs(dh) * 2) * Math.exp(-q * q));
    }
  }

  step(dt) {
    const N = this.N, h = this.h, v = this.v, c2 = this.c2, dx2 = this.dx * this.dx;
    let cmax = 0;
    for (let i = 0; i < N; i++) cmax = Math.max(cmax, c2[i]);
    const sub = Math.max(1, Math.ceil((dt * Math.sqrt(cmax)) / (0.5 * this.dx)));
    const h1 = dt / Math.min(sub, 200);
    for (let k = 0; k < Math.min(sub, 200); k++) {
      for (let i = 1; i < N - 1; i++) {
        if (!c2[i]) { v[i] = 0; h[i] = 0; continue; }
        // A dry neighbour acts as a wall (mirror).
        const l = c2[i - 1] ? h[i - 1] : h[i], r = c2[i + 1] ? h[i + 1] : h[i];
        v[i] += (c2[i] * (l - 2 * h[i] + r) / dx2 - 0.25 * v[i]) * h1;
      }
      for (let i = 1; i < N - 1; i++) h[i] += v[i] * h1;
      // Open ends soak waves up.
      for (let i = 0; i < 24; i++) { const k2 = 1 - (24 - i) / 240; h[i] *= k2; h[N - 1 - i] *= k2; v[i] *= k2; v[N - 1 - i] *= k2; }
    }
    for (let i = 0; i < N; i++) this.foam[i] *= Math.exp(-dt / 2.5);
  }

  energy() {
    let e = 0;
    for (let i = 0; i < this.N; i += 4) e += this.h[i] * this.h[i] + this.v[i] * this.v[i] * 0.01;
    return e / (this.N / 4);
  }
}
