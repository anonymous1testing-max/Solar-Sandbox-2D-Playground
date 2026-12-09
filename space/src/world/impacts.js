// Solar Sandbox: Space — what happens when a thrown model hits the ground.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Ported from the author's Globe Playground ("Giant models & impacts"):
//
// - The impact is sized like Globe Playground's: a body of diameter L
//   (the model's longest side) at 800 kg/m³, E = ½mv². The crater follows
//   the pi-scaling of Collins, Melosh & Marcus (2005):
//     D_tc = 1.161 (ρ_i/ρ_t)^⅓ L^0.78 v^0.44 g^−0.22 sin^⅓θ,
//   final diameter 1.25 D_tc for a simple crater, depth D/5.
// - A gentle landing (under 10 kg of TNT) digs no crater: a thud and a small
//   puff of dust sized to its speed and size.
// - Harder: a crater in the ground, a dust cloud (thick air billows and
//   lingers, thin air throws it far, no air = silent ballistic arcs), glowing
//   cracks from 42 GJ, and from 420 GJ a fireball, a flash and a blast that
//   shoves everything nearby.
//
// Everything here lives in a world's turning frame: s (m along the surface)
// and y (m above sea level).

import { clamp, TAU } from '../core/units.js';
import { surfaceOf } from '../physics/explorer.js';
import { airDensity } from './terrain.js';
import { oceanOf } from './ocean.js';

export const TNT = 4.184e6; // J per kg of TNT
const GENTLE = 1e-8 * 4.184e15; // 10 kg TNT (Globe Playground's threshold)
const CRACKS = 1e-5 * 4.184e15;
const BLAST = 1e-4 * 4.184e15;
const SHOVE = 1e-6 * 4.184e15;

/** Globe Playground's impact sums: L (m), v (m/s), g (m/s²), at 75° from the horizontal. */
export function impactSize(L, v, g, rhoI = 800, rhoT = 2500) {
  const m = rhoI * (4 / 3) * Math.PI * (L / 2) ** 3;
  const E = 0.5 * m * v * v;
  const Dtc = 1.161 * Math.cbrt(rhoI / rhoT) * L ** 0.78 * v ** 0.44 * g ** -0.22 * Math.cbrt(Math.sin((75 * Math.PI) / 180));
  // Simple craters below the transition diameter (3.2 km on Earth, scaled by gravity).
  const Dc = (3200 * 9.81) / g;
  const Df = Dtc < Dc ? 1.25 * Dtc : 1.17 * Dtc ** 1.13 * Dc ** -0.13;
  const dep = Dtc < Dc ? Df / 5 : 1.04 * (Df / 1000) ** 0.301 * 1000;
  return { m, E, kg: E / TNT, Df, dep };
}

/** "12 kg", "3.4 t", "18 kt", "1.2 Mt" of TNT. */
export function fmtTnt(kg) {
  if (kg < 1000) return `${kg < 10 ? kg.toFixed(1) : Math.round(kg)} kg`;
  const t = kg / 1000;
  if (t < 1000) return `${t < 10 ? t.toFixed(1) : Math.round(t)} t`;
  if (t < 1e6) return `${(t / 1e3).toFixed(t < 1e4 ? 1 : 0)} kt`;
  return `${(t / 1e6).toFixed(t < 1e7 ? 1 : 0)} Mt`;
}
const fmtM = (m) => (m < 1 ? `${Math.round(m * 100)} cm` : m < 1000 ? `${m < 10 ? m.toFixed(1) : Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

/** Dig a crater into a world (kept on the body, so saves and edits keep it). */
export function addCrater(body, surface, s, Df, dep) {
  if (!(Df > 0.05)) return;
  body.dents = body.dents || [];
  body.dents.push({ s, r: Df / 2, d: Math.max(0.01, dep) });
  if (body.dents.length > 40) body.dents.shift();
  // The sea's cached coastal tables and ripples were built from the old ground.
  const oc = oceanOf(surface);
  if (oc) { oc.chunks.clear(); oc.sim = null; }
}

const rnd = (a, b) => a + Math.random() * (b - a);

/** Dust, cracks, fireballs and flashes from impacts, stepped and drawn each frame. */
export class ImpactFx {
  constructor() {
    this.p = []; // particles
    this.cracks = [];
    this.blasts = [];
    this.flash = 0;
  }

  get busy() { return this.p.length || this.cracks.length || this.blasts.length || this.flash > 0.01; }

  emit(q) {
    if (this.p.length > 2400) this.p.splice(0, this.p.length - 2400);
    this.p.push({ age: 0, ...q });
  }

  /**
   * A model hit the ground. body, surface, s, y (the ground there), v (m/s
   * straight down), L (m), g. Returns { kind, msg, E, kg, Df, dep, Rc }.
   */
  hit(o) {
    const { body, s, y, v, L, g, name } = o;
    const air = airDensity(body, Math.max(0, y)) > 1e-3;
    const rr = air ? clamp((airDensity(body, Math.max(0, y)) || 0) / 1.2, 0.03, 8) : 0;
    // The impactor's real size and density when given (a sphere of the same volume).
    const ph = impactSize(o.Leq ?? L, v, g, o.rhoI ?? 800);
    const dust = o.dust || '#a8977f';
    if (ph.E < GENTLE) {
      // A thud and a little puff, sized to its real speed and size.
      const g0 = clamp(v / 10, 0.12, 1);
      const sg = Math.max(L * 0.3, 0.2) * g0;
      const n = clamp(Math.round(6 + 34 * g0), 6, 40);
      for (let i = 0; i < n; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const sp = sg * rnd(0.3, 1.2) * (air ? 1 / (1 + 0.3 * rr) : 2);
        const vs = side * sp * rnd(0.4, 1), vy = sp * (air ? 0.25 : 1) * rnd(0.2, 0.8);
        if (air) this.emit({ kind: 'dust', body, s: s + side * rnd(0, L * 0.4), y: y + sg * 0.05, vs, vy, life: rnd(1.5, 4) * (0.5 + Math.min(1.5, rr)), s0: sg * 0.25, s1: sg * rnd(0.8, 1.8) + 0.2, drag: 0.5 + 1.2 * rr, buoy: 0, gr: 0, col: dust });
        else this.emit({ kind: 'dust', body, s: s + side * rnd(0, L * 0.4), y: y + sg * 0.05, vs: vs * 2, vy: vy * 2, life: rnd(2, 5), s0: sg * 0.05, s1: sg * 0.15 + 0.2, drag: 0, buoy: 0, gr: 1, col: dust });
      }
      return { kind: 'land', E: ph.E, kg: ph.kg, air, msg: `${name} lands (${v.toFixed(1)} m/s)` };
    }
    // A real impact: a crater, a dust cloud, and for big ones cracks and a blast.
    const Rc = ph.Df / 2;
    const sc = Math.max(Rc, L * 0.5, 0.5);
    addCrater(body, o.surface, s, ph.Df, ph.dep);
    const n = clamp(Math.round(80 + 60 * Math.log10(1 + sc * 10)), 80, 320);
    for (let i = 0; i < n; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const sp = sc * rnd(0.3, 1.5) * (air ? 1 / (1 + 0.3 * rr) : 2.4);
      const vs = side * sp * rnd(0.3, 1), vy = sp * (air ? 0.3 : 1.2) * rnd(0.3, 1);
      const y0 = y + sc * 0.03;
      if (air) this.emit({ kind: 'dust', body, s: s + side * rnd(0, Rc), y: y0, vs, vy, life: rnd(6, 14) * (0.5 + Math.min(2.5, rr)), s0: sc * 0.3, s1: sc * rnd(1, 2.2) * (0.7 + 0.3 * Math.min(2, rr)) + 1, drag: 0.5 + 1.6 * rr, buoy: rr < 0.25 ? 0 : sc * 0.01, gr: rr < 0.25 ? 1 : 0, col: dust });
      else this.emit({ kind: 'dust', body, s: s + side * rnd(0, Rc), y: y0, vs, vy, life: rnd(4, 9), s0: sc * 0.08, s1: sc * 0.25 + 0.5, drag: 0, buoy: 0, gr: 1, col: dust });
    }
    // Rocks thrown out of the crater (ejecta), falling back in arcs.
    const nr = clamp(Math.round(10 + Math.log10(1 + ph.kg) * 6), 10, 60);
    for (let i = 0; i < nr; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const sp = Math.sqrt(g * Rc * rnd(0.3, 2.5));
      const a = rnd(0.6, 1.2);
      this.emit({ kind: 'rock', body, s: s + side * rnd(0, Rc * 0.6), y: y + 0.1, vs: side * sp * Math.cos(a), vy: sp * Math.sin(a), life: 12, s0: Math.max(0.05, Rc * rnd(0.02, 0.07)), s1: 0, drag: air ? 0.05 : 0, buoy: 0, gr: 1, col: dust });
    }
    if (ph.E >= CRACKS) this.crackField(body, s, Rc, ph.E < 1e-3 * 4.184e15 ? 0.15 : 0.8);
    if (ph.E >= BLAST) {
      const W = ph.kg;
      this.blasts.push({ body, s, y, age: 0, life: clamp(2 + Math.log10(W) * 0.8, 2, 10), R: clamp(1.5 * Math.cbrt(W), 2, 5e4), air, c: air ? 340 : 0 });
    }
    // Globe Playground: a screen flash only above 10 t of TNT.
    const Mt = ph.E / 4.184e15;
    if (Mt > 0.01) this.flash = Math.max(this.flash, clamp(Math.log10(1 + Mt * 100) * 0.15, 0, 0.5));
    const msg = `💥 ${name} impact: ${fmtTnt(ph.kg)} TNT · crater ${fmtM(ph.Df)}${air ? '' : ' · vacuum: silent'}`;
    return { kind: 'crater', E: ph.E, kg: ph.kg, Df: ph.Df, dep: ph.dep, Rc, air, shove: ph.E >= SHOVE, msg };
  }

  /** Glowing cracks spreading out from the crater, down into the rock. */
  crackField(body, s, Rc, heat) {
    const nb = clamp(Math.round(4 + Math.log10(1 + Rc) * 2.5), 4, 9);
    for (let k = 0; k < nb; k++) {
      const pts = [];
      const dir = k % 2 ? 1 : -1;
      let x = s + dir * Rc * rnd(0.2, 0.8), d = Rc * 0.18;
      let a = rnd(0.25, 1.2); // angle below the horizontal
      const st = Math.max(Rc * 0.12, 0.3);
      const ns = 6 + Math.floor(Math.random() * 10);
      for (let i = 0; i < ns; i++) {
        pts.push([x, d]);
        a = clamp(a + rnd(-0.38, 0.38), 0.05, 1.5);
        x += dir * Math.cos(a) * st;
        d += Math.sin(a) * st;
      }
      this.cracks.push({ body, pts, w: Math.max(0.08, Rc * 0.05), heat, age: 0, life: rnd(25, 50) * (0.5 + heat) });
    }
  }

  /** Move the dust and rocks, cool the cracks, grow the fireballs. */
  step(dt, sys) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    this.flash *= Math.exp(-dt * 3);
    const keep = [];
    for (const q of this.p) {
      q.age += dt;
      if (q.age > q.life) continue;
      const b = q.body;
      const g = b.gm / (b.radius * b.radius);
      if (q.gr) q.vy -= g * dt;
      if (q.buoy) q.vy += q.buoy * dt * Math.exp(-q.age / 3);
      if (q.rise) q.vy += q.rise * dt; // hot gas rises
      if (q.drag) { const k = Math.exp(-q.drag * dt); q.vs *= k; q.vy *= k; }
      q.s += q.vs * dt;
      q.y += q.vy * dt;
      if (q.gr && q.vy < 0) {
        // Falling back: stop on the ground (rocks lie there a moment, dust settles).
        const R = b.radius;
        const gh = surfaceOf(b).heightAt(((((q.s / R) % TAU) + TAU) % TAU), 2);
        if (q.y < gh) { q.y = gh; q.vs *= 0.3; q.vy = 0; q.life = Math.min(q.life, q.age + (q.kind === 'rock' ? 4 : 1.5)); }
      }
      keep.push(q);
    }
    this.p = keep;
    for (const c of this.cracks) c.age += dt;
    this.cracks = this.cracks.filter((c) => c.age < c.life && sys.bodies.includes(c.body));
    for (const b of this.blasts) b.age += dt;
    this.blasts = this.blasts.filter((b) => b.age < b.life);
  }
}

/** The blast from a big impact: shove models (and the astronaut) out from it. */
export function blastPush(dist, Rc) {
  const q = dist < Rc ? 1 : (Rc / Math.max(dist, 1e-3)) ** 1.5;
  return Math.min(30, 10 * q);
}

