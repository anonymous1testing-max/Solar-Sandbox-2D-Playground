// Solar Sandbox: Space — N-body gravity for the whole system.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Every body pulls on every other body with Newton's law, a = GM / r², using
// real masses and distances. There is no softening and no cap on the force:
// accuracy comes from the time step instead. The integrator is kick-drift-kick
// leapfrog with a step tied to the shortest dynamical time of any pair,
// h = η·sqrt(r³ / (μᵢ + μⱼ)), so a moon skimming a giant planet is stepped
// finely while the outer planets are not slowed down for it.

import { DEG, TAU, wrapAngle } from '../core/units.js';
import { SOLAR_SYSTEM, getBodyData } from '../data/bodies.js';
import { applyRails, holdTidal } from './orbits.js';

export const ETA = 0.02; // steps ≈ 2π/ETA ≈ 314 per orbit of the tightest pair

/** Solve Kepler's equation M = E − e·sin E for the eccentric anomaly E. */
export function solveKepler(M, e) {
  M = wrapAngle(M);
  let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
  for (let i = 0; i < 50; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-14) break;
  }
  return E;
}

/**
 * Position and velocity relative to the parent for a Keplerian orbit in the
 * plane. mu = G·(M_parent + m). Angles in degrees.
 */
export function stateFromElements(mu, a, e, lonPeri, meanLon, retro = false) {
  const M = (meanLon - lonPeri) * DEG;
  const E = solveKepler(M, e);
  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const b = a * Math.sqrt(1 - e * e);
  const n = Math.sqrt(mu / (a * a * a));
  const Edot = n / (1 - e * cosE);
  let px = a * (cosE - e);
  let py = b * sinE;
  let pvx = -a * sinE * Edot;
  let pvy = b * cosE * Edot;
  if (retro) { py = -py; pvy = -pvy; }
  const w = lonPeri * DEG;
  const c = Math.cos(w);
  const s = Math.sin(w);
  return { x: px * c - py * s, y: px * s + py * c, vx: pvx * c - pvy * s, vy: pvx * s + pvy * c };
}

let nextUid = 1;

/** Build a simulation body from catalogue data (or a custom spec). */
export function makeBody(spec) {
  const rotH = spec.rotH || 24;
  const tilt = (spec.tilt || 0) * DEG;
  const b = {
    uid: nextUid++,
    id: spec.id,
    name: spec.name,
    group: spec.group || 'custom',
    kind: spec.kind || 'rocky',
    gm: spec.gm,
    radius: spec.radius,
    x: 0, y: 0, vx: 0, vy: 0, ax: 0, ay: 0,
    tilt,
    // Spin about the body's own axis (rad/s). In the flat orbital plane the
    // ground turns the same way unless the axis is flipped past 90°.
    spinRate: TAU / (rotH * 3600),
    spin0: spec.spin0 ?? 0,
    rotH,
    atmo: spec.atmo || null,
    temp: spec.temp || { day: 200, night: 100 },
    color: spec.color || '#888888',
    ocean: !!spec.ocean,
    clouds: spec.clouds || null,
    rings: spec.rings || null,
    seed: spec.seed ?? hashString(spec.id || spec.name || 'body'),
    blurb: spec.blurb || '',
    custom: !!spec.custom,
    // Orbit helper extras: Kepler rails ("Locked" orbit) and tidal lock.
    rails: spec.rails || null,
    tidal: spec.tidal || null,
    // World editor extras: oblateness (0 = round), an uploaded surface
    // picture (data URL), terrain relief and crater scale factors.
    flatten: spec.flatten || 0,
    texture: spec.texture || null,
    landRef: spec.landRef || null, // continents read from a picture (see world/picture.js)
    relief: spec.relief ?? 1,
    craters: spec.craters ?? 1,
    cloudCover: spec.cloudCover || 0, // custom cloud deck, 0..1 of the sky
    seaState: spec.seaState ?? 1, // waves: 0 calm … 3 storm
    // Impact craters: { s: m along the surface, r: rim radius (m), d: depth (m) }.
    dents: Array.isArray(spec.dents) ? spec.dents.filter((q) => q && Number.isFinite(q.s) && q.r > 0 && q.d > 0).slice(-40) : [],
    atmoColor: spec.atmoColor || null, // colour of the air glow (null = automatic)
    look: spec.look || null, // a copied world keeps its original's look (terrain, bands, clouds)
    rev: 0, // bumped by the world editor so maps and terrain are rebuilt
    alive: true,
  };
  if (spec.spinRate !== undefined) b.spinRate = spec.spinRate;
  return b;
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export class SolarSystem {
  constructor() {
    this.bodies = [];
    this.t = 0; // seconds since the start date
    this.h = 60; // last step size
    this.minDyn2 = Infinity;
    this.events = []; // { type: 'merge', a, b } — drained by the game each frame
    this.stepsLastAdvance = 0;
  }

  /** The real Solar System at the start date (around J2000). */
  static real() {
    const sys = new SolarSystem();
    for (const d of SOLAR_SYSTEM) sys.bodies.push(makeBody(d));
    // Place bodies parent-first so moons are positioned around their planet.
    const byId = new Map(sys.bodies.map((b) => [b.id, b]));
    for (const d of SOLAR_SYSTEM) {
      if (!d.parent) continue;
      const b = byId.get(d.id);
      const p = byId.get(d.parent);
      const st = stateFromElements(p.gm + b.gm, d.a, d.e, d.lonPeri, d.meanLon, d.retro);
      b.x = p.x + st.x; b.y = p.y + st.y;
      b.vx = p.vx + st.vx; b.vy = p.vy + st.vy;
    }
    sys.toBarycentre();
    sys.computeAcc();
    return sys;
  }

  get(id) {
    return this.bodies.find((b) => b.id === id && b.alive) || null;
  }

  byUid(uid) {
    return this.bodies.find((b) => b.uid === uid) || null;
  }

  /** Shift to the centre-of-mass frame so the system does not drift away. */
  toBarycentre() {
    let m = 0, x = 0, y = 0, vx = 0, vy = 0;
    for (const b of this.bodies) {
      m += b.gm; x += b.gm * b.x; y += b.gm * b.y; vx += b.gm * b.vx; vy += b.gm * b.vy;
    }
    if (!m) return;
    x /= m; y /= m; vx /= m; vy /= m;
    for (const b of this.bodies) { b.x -= x; b.y -= y; b.vx -= vx; b.vy -= vy; }
  }

  /** Note whether any body rides rails or holds a forced tidal lock. */
  refreshFlags() {
    this.railed = this.bodies.some((b) => b.rails);
    this.tidalForced = this.bodies.some((b) => b.tidal && b.tidal.mode === 'forced');
  }

  /** Accelerations from every pair; records the tightest dynamical time. */
  computeAcc() {
    const bs = this.bodies;
    const n = bs.length;
    for (let i = 0; i < n; i++) { bs[i].ax = 0; bs[i].ay = 0; }
    let minDyn2 = Infinity;
    let hit = null;
    for (let i = 0; i < n; i++) {
      const a = bs[i];
      for (let j = i + 1; j < n; j++) {
        const b = bs[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const r2 = dx * dx + dy * dy;
        const r = Math.sqrt(r2);
        const inv3 = 1 / (r2 * r);
        a.ax += b.gm * dx * inv3; a.ay += b.gm * dy * inv3;
        b.ax -= a.gm * dx * inv3; b.ay -= a.gm * dy * inv3;
        const dyn2 = (r2 * r) / (a.gm + b.gm);
        if (dyn2 < minDyn2) minDyn2 = dyn2;
        if (r < a.radius + b.radius && !hit) hit = [a, b];
      }
    }
    this.minDyn2 = minDyn2;
    return hit;
  }

  /** Largest stable step right now. */
  stepSize() {
    return Number.isFinite(this.minDyn2) ? ETA * Math.sqrt(this.minDyn2) : 3600;
  }

  /** One kick-drift-kick step of length h (accelerations must be current). */
  step(h) {
    const bs = this.bodies;
    const hh = h * 0.5;
    for (const b of bs) {
      b.vx += b.ax * hh; b.vy += b.ay * hh;
      b.x += b.vx * h; b.y += b.vy * h;
    }
    this.t += h;
    this.h = h;
    if (this.railed) applyRails(this);
    const hit = this.computeAcc();
    for (const b of bs) { b.vx += b.ax * hh; b.vy += b.ay * hh; }
    if (this.railed) applyRails(this);
    if (this.tidalForced) holdTidal(this);
    if (hit) this.merge(hit[0], hit[1]);
  }

  /**
   * Advance by dt seconds using at most maxSteps steps. Returns the time
   * actually simulated (less than dt if the step budget ran out).
   * onStep(h) runs after every step so passengers can keep up.
   */
  advance(dt, maxSteps = 4000, onStep = null) {
    let done = 0;
    let steps = 0;
    while (done < dt && steps < maxSteps) {
      const h = Math.min(this.stepSize(), dt - done);
      this.step(h);
      if (onStep) onStep(h);
      done += h;
      steps++;
    }
    this.stepsLastAdvance = steps;
    return done;
  }

  /** Perfectly inelastic merge: momentum and volume are conserved. */
  merge(a, b) {
    const big = a.gm >= b.gm ? a : b;
    const small = big === a ? b : a;
    // Where and how fast it hit (before the two become one).
    const hit = { v: Math.hypot(small.vx - big.vx, small.vy - big.vy), dx: small.x - big.x, dy: small.y - big.y };
    const m = big.gm + small.gm;
    big.vx = (big.gm * big.vx + small.gm * small.vx) / m;
    big.vy = (big.gm * big.vy + small.gm * small.vy) / m;
    big.x = (big.gm * big.x + small.gm * small.x) / m;
    big.y = (big.gm * big.y + small.gm * small.y) / m;
    big.radius = Math.cbrt(big.radius ** 3 + small.radius ** 3);
    big.gm = m;
    small.alive = false;
    // A collision knocks the survivor off any rails.
    big.rails = null;
    this.bodies = this.bodies.filter((x) => x !== small);
    this.refreshFlags();
    this.events.push({ type: 'merge', into: big, lost: small, x: big.x, y: big.y, ...hit });
    this.computeAcc();
  }

  add(body) {
    this.bodies.push(body);
    this.refreshFlags();
    this.computeAcc();
    return body;
  }

  remove(body) {
    body.alive = false;
    this.bodies = this.bodies.filter((x) => x !== body);
    this.refreshFlags();
    this.computeAcc();
  }

  /** Rotation angle of a body about its axis at the current time. */
  spinAngle(b) {
    return b.spin0 + b.spinRate * this.t;
  }

  /** Spin rate seen in the orbital plane (negative when the axis is flipped). */
  planarSpin(b) {
    return Math.cos(b.tilt) >= 0 ? b.spinRate : -b.spinRate;
  }

  planarAngle(b) {
    return b.spin0 + this.planarSpin(b) * this.t;
  }

  /** Total energy (per G) — for tests. */
  energy() {
    const bs = this.bodies;
    let e = 0;
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i];
      e += 0.5 * a.gm * (a.vx * a.vx + a.vy * a.vy);
      for (let j = i + 1; j < bs.length; j++) {
        const b = bs[j];
        e -= (a.gm * b.gm) / Math.hypot(b.x - a.x, b.y - a.y);
      }
    }
    return e;
  }

  /**
   * For each body, the body it orbits and its sphere of influence
   * r_SOI = d·(m/M)^0.4. Heavier bodies are resolved first, and a body's parent
   * is the heavier body with the smallest sphere of influence that contains it
   * (so the Moon orbits the Earth even though the Sun pulls on it harder).
   */
  hierarchy() {
    const out = new Map();
    const sorted = [...this.bodies].sort((a, b) => b.gm - a.gm);
    for (const b of sorted) {
      let parent = null;
      let best = Infinity;
      for (const [p, h] of out) {
        if (parent && h.soi >= best) continue;
        const d = Math.hypot(p.x - b.x, p.y - b.y);
        if (d < h.soi) { parent = p; best = h.soi; }
      }
      const soi = parent ? Math.hypot(parent.x - b.x, parent.y - b.y) * (b.gm / parent.gm) ** 0.4 : Infinity;
      out.set(b, { parent, soi });
    }
    return out;
  }

  /**
   * The body whose sphere of influence holds the point (x, y): the smallest
   * sphere of influence that contains it, or the heaviest body.
   */
  primaryAt(x, y, hier = this.hierarchy()) {
    let best = null;
    let bestSoi = Infinity;
    for (const [b, h] of hier) {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < h.soi && h.soi < bestSoi) { best = b; bestSoi = h.soi; }
    }
    if (!best) best = this.bodies.reduce((a, b) => (b.gm > a.gm ? b : a), this.bodies[0]);
    return best;
  }

  /** Velocity for a circular prograde orbit around `p` at point (x, y). */
  circularVelocity(p, x, y, gm = 0) {
    const dx = x - p.x;
    const dy = y - p.y;
    const r = Math.hypot(dx, dy) || 1;
    const v = Math.sqrt((p.gm + gm) / r);
    return { vx: p.vx - (dy / r) * v, vy: p.vy + (dx / r) * v };
  }

  serialize() {
    return {
      t: this.t,
      bodies: this.bodies.map((b) => ({
        id: b.id, name: b.name, group: b.group, kind: b.kind, gm: b.gm, radius: b.radius,
        x: b.x, y: b.y, vx: b.vx, vy: b.vy, tilt: b.tilt / DEG, rotH: b.rotH, spin0: b.spin0,
        atmo: b.atmo, temp: b.temp, color: b.color, ocean: b.ocean, clouds: b.clouds,
        rings: b.rings, seed: b.seed, blurb: b.blurb, custom: b.custom,
        rails: b.rails, tidal: b.tidal, spinRate: b.spinRate, flatten: b.flatten, texture: b.texture, landRef: b.landRef || undefined,
        relief: b.relief, craters: b.craters, cloudCover: b.cloudCover, seaState: b.seaState, atmoColor: b.atmoColor, look: b.look,
        dents: b.dents?.length ? b.dents : undefined,
      })),
    };
  }

  static deserialize(data) {
    const sys = new SolarSystem();
    sys.t = +data.t || 0;
    for (const s of data.bodies || []) {
      if (!(s.gm > 0) || !(s.radius > 0)) continue;
      const known = getBodyData(s.id);
      const b = makeBody({ ...(known || {}), ...s });
      b.x = +s.x; b.y = +s.y; b.vx = +s.vx; b.vy = +s.vy;
      if ([b.x, b.y, b.vx, b.vy].every(Number.isFinite)) sys.bodies.push(b);
    }
    sys.refreshFlags();
    sys.computeAcc();
    return sys;
  }
}

/** Surface gravity, escape speed and bulk density of a body. */
export function surfaceStats(gm, radius) {
  const G = 6.6743e-11;
  const mass = gm / G;
  return {
    mass,
    g: gm / (radius * radius),
    escape: Math.sqrt((2 * gm) / radius),
    density: mass / ((4 / 3) * Math.PI * radius ** 3),
    lowOrbitPeriod: TAU * Math.sqrt(radius ** 3 / gm),
  };
}
