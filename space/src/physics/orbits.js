// Solar Sandbox: Space — the orbit helper.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Given a spot and a parent (or two parents for a circumbinary orbit, which
// circles their shared centre of mass), work out the launch velocity for an
// orbit of chosen eccentricity, prograde or retrograde, with the spot as the
// closest point (periapsis). Also:
//  - "Locked" orbits ride fixed Kepler rails around their parent instead of
//    feeling every tug (they still pull on everything else);
//  - tidal lock: spin once per orbit, so one face always looks at the parent
//    ("yes" sets it up once, "forced" holds it exactly every step).

import { TAU, wrapAngle } from '../core/units.js';
import { solveKepler } from './system.js';

/** Combined centre (position, velocity, GM) of one or two parent bodies. */
export function centreOf(p1, p2 = null) {
  if (!p2) return { x: p1.x, y: p1.y, vx: p1.vx, vy: p1.vy, gm: p1.gm };
  const m = p1.gm + p2.gm;
  return {
    x: (p1.gm * p1.x + p2.gm * p2.x) / m, y: (p1.gm * p1.y + p2.gm * p2.y) / m,
    vx: (p1.gm * p1.vx + p2.gm * p2.vx) / m, vy: (p1.gm * p1.vy + p2.gm * p2.vy) / m,
    gm: m,
  };
}

/**
 * Launch state for the helper. pos: {x, y}; gm: the new body's GM;
 * opt: { parent, parent2, e (0…0.95), retro }.
 * Returns { vx, vy, a, e, period, peri, apo, r, mu, centre } (SI).
 */
export function helperOrbit(pos, gm, opt) {
  const c = centreOf(opt.parent, opt.parent2 || null);
  const dx = pos.x - c.x, dy = pos.y - c.y;
  const r = Math.hypot(dx, dy) || 1;
  const e = Math.min(Math.max(+opt.e || 0, 0), 0.95);
  const mu = c.gm + gm;
  const v = Math.sqrt((mu * (1 + e)) / r);
  const s = opt.retro ? -1 : 1;
  const a = r / (1 - e);
  return {
    vx: c.vx - s * (dy / r) * v, vy: c.vy + s * (dx / r) * v,
    a, e, r, mu, centre: c,
    period: TAU * Math.sqrt((a * a * a) / mu),
    peri: r, apo: a * (1 + e),
  };
}

/**
 * Orbital elements of a body's motion about a centre (2D). Returns
 * { a, e, w (periapsis angle), M (mean anomaly), n, retro, bound, period }.
 */
export function elementsOf(rx, ry, vx, vy, mu) {
  const r = Math.hypot(rx, ry);
  const v2 = vx * vx + vy * vy;
  const hz = rx * vy - ry * vx;
  const eps = v2 / 2 - mu / r;
  if (eps >= 0) return { bound: false };
  const a = -mu / (2 * eps);
  // Eccentricity vector.
  const ex = (vy * hz) / mu - rx / r, ey = (-vx * hz) / mu - ry / r;
  const e = Math.hypot(ex, ey);
  const retro = hz < 0;
  const w = e > 1e-9 ? Math.atan2(ey, ex) : Math.atan2(ry, rx);
  // True anomaly measured in the direction of motion.
  let nu = Math.atan2(ry, rx) - w;
  if (retro) nu = -nu;
  nu = wrapAngle(nu);
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  const M = E - e * Math.sin(E);
  const n = Math.sqrt(mu / (a * a * a));
  return { bound: true, a, e, w, M, n, retro, period: TAU / n };
}

/** Position and velocity on a Kepler orbit (elements from elementsOf) after time dt. */
export function propagate(el, mu, dt) {
  const M = el.M + el.n * dt;
  const E = solveKepler(M, el.e);
  const cosE = Math.cos(E), sinE = Math.sin(E);
  const b = el.a * Math.sqrt(1 - el.e * el.e);
  const Edot = el.n / (1 - el.e * cosE);
  let px = el.a * (cosE - el.e), py = b * sinE;
  let pvx = -el.a * sinE * Edot, pvy = b * cosE * Edot;
  if (el.retro) { py = -py; pvy = -pvy; }
  const c = Math.cos(el.w), s = Math.sin(el.w);
  return { x: px * c - py * s, y: px * s + py * c, vx: pvx * c - pvy * s, vy: pvx * s + pvy * c };
}

/**
 * Put body b on Kepler rails around parent(s) from its current state.
 * Stored by parent id so it survives save and load.
 */
export function lockOrbit(sys, b, p1, p2 = null) {
  const c = centreOf(p1, p2);
  const mu = c.gm + b.gm;
  const el = elementsOf(b.x - c.x, b.y - c.y, b.vx - c.vx, b.vy - c.vy, mu);
  if (!el.bound) { b.rails = null; return false; }
  b.rails = { p1: p1.id, p2: p2 ? p2.id : null, a: el.a, e: el.e, w: el.w, M0: el.M, t0: sys.t, retro: el.retro };
  return true;
}

/** Move every body on rails to where its Kepler orbit has it now. */
export function applyRails(sys) {
  for (const b of sys.bodies) {
    const r = b.rails;
    if (!r) continue;
    const p1 = sys.get(r.p1), p2 = r.p2 ? sys.get(r.p2) : null;
    if (!p1 || (r.p2 && !p2) || p1 === b || p2 === b) { b.rails = null; continue; }
    const c = centreOf(p1, p2);
    const mu = c.gm + b.gm;
    const n = Math.sqrt(mu / (r.a * r.a * r.a));
    const st = propagate({ a: r.a, e: r.e, w: r.w, M: r.M0, n, retro: r.retro }, mu, sys.t - r.t0);
    b.x = c.x + st.x; b.y = c.y + st.y; b.vx = c.vx + st.vx; b.vy = c.vy + st.vy;
  }
}

/** The body (or centre) a body's tidal lock faces. */
function lockTarget(sys, b) {
  const t = b.tidal;
  if (!t) return null;
  const p1 = sys.get(t.p1);
  if (!p1 || p1 === b) return null;
  const p2 = t.p2 ? sys.get(t.p2) : null;
  return centreOf(p1, p2);
}

/**
 * Tidal lock: turn b once per orbit so the side at body-fixed angle π faces
 * its parent. mode 'yes' sets the spin once; 'forced' (see holdTidal) keeps
 * it exact every step, even on an eccentric orbit.
 */
export function setTidalLock(sys, b, mode, p1, p2 = null) {
  if (!mode || mode === 'no' || !p1) { b.tidal = null; return; }
  b.tidal = { mode, p1: p1.id, p2: p2 ? p2.id : null };
  b.tilt = 0;
  const c = centreOf(p1, p2);
  const rx = b.x - c.x, ry = b.y - c.y;
  const r2 = rx * rx + ry * ry;
  // Angular rate of the line to the parent (negative for retrograde).
  const rate = (rx * (b.vy - c.vy) - ry * (b.vx - c.vx)) / r2;
  const el = elementsOf(rx, ry, b.vx - c.vx, b.vy - c.vy, c.gm + b.gm);
  // Synchronous rotation: one turn per orbit, in the direction of the orbit.
  const w = el.bound ? (el.retro ? -el.n : el.n) : rate;
  b.spinRate = w;
  b.rotH = Math.abs(TAU / w) / 3600;
  const face = Math.atan2(-ry, -rx); // direction from b to its parent
  b.spin0 = face - Math.PI - w * sys.t;
}

/** Keep 'forced' tidal locks exact: called after every step. */
export function holdTidal(sys) {
  for (const b of sys.bodies) {
    if (!b.tidal || b.tidal.mode !== 'forced') continue;
    const c = lockTarget(sys, b);
    if (!c) { b.tidal = null; continue; }
    const rx = b.x - c.x, ry = b.y - c.y;
    const rate = (rx * (b.vy - c.vy) - ry * (b.vx - c.vx)) / (rx * rx + ry * ry);
    b.spinRate = rate;
    b.rotH = Math.abs(TAU / (rate || 1e-30)) / 3600;
    b.spin0 = Math.atan2(-ry, -rx) - Math.PI - rate * sys.t;
  }
}
