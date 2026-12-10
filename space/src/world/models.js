// Solar Sandbox: Space — 3D models standing in the world.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Models live in a world's turning frame: s (m) along the surface and y (m)
// above sea level, for the middle of their base. They fall, land and settle
// on the ground (tipping with its slope), and in the sea they float or sink
// by Archimedes: the water they push aside holds them up. Some fill with
// water and go down after a while (cars, houses, capsules). Waves rock
// what floats, and hitting the water throws a splash.

import { MODEL_META } from '../data/models-data.js';
import { clamp, TAU } from '../core/units.js';
import { oceanOf, WATER_DENSITY } from './ocean.js';
import { airDensity, hasSolidSurface } from './terrain.js';

export const MODELS = MODEL_META;
/** How small and how big a model can be made (m, its longest side). */
export const MODEL_MIN = 0.01, MODEL_MAX = 200e3;
/** The Sun's diameter: a Stellar Core can be made as big as the Sun. */
export const CORE_MAX = 1.3927e9;
export const modelMeta = (id) => MODELS.find((m) => m.id === id);
/** The biggest a model can be made (m, its longest side). */
export const modelMax = (meta) => (meta?.proc === 'core' ? CORE_MAX : MODEL_MAX);
export const MODEL_GROUPS = [['vehicle', 'Vehicles'], ['space', 'Spacecraft'], ['building', 'Buildings'], ['nature', 'Nature'], ['machine', 'Objects']];

// How each is turned toward you: vehicles side-on, others three-quarter.
const YAW = { car: 1.2, ship: 1.25, sub: 1.25, plane: 1.15, rover: 1.0, bridge: 0.25, capsule: 0.5, lander: 0.6 };
// What fills up with water and sinks (time to flood, s).
const FLOODS = { car: 40, rover: 60, house: 120, capsule: 90, lander: 70, satellite: 30, station: 150, plane: 60, tower: 200, dome: 200, telescope: 120 };


let nextId = 1;

export class Model {
  constructor(key, body, s, y, scale = 1) {
    this.uid = nextId++;
    this.key = key;
    this.meta = modelMeta(key);
    this.body = body;
    this.s = s; this.y = y;
    this.vs = 0; this.vy = 0;
    this.ang = 0; this.angV = 0;
    this.scale = scale;
    this.yaw = YAW[key] ?? 0.55;
    this.flood = 0;
    this.sub = 0;
    this.grounded = false;
    this.screen = null; // where it was drawn: { x, y, r }
    this.held = false; // being dragged by a finger
    // In space: { ref, x, y, vx, vy }, position and velocity (m, m/s) relative
    // to the body `ref`, in the non-turning frame. Real N-body gravity flies
    // it; s and y are then kept up to date as where it is over `body`.
    this.space = null;
  }

  get size() { return this.meta.size * this.scale; }
  /** Extent along the surface, height, and depth (m), as seen side-on. */
  dims() {
    const [ex, ey, ez] = this.meta.ext || [1, 1, 1];
    const c = Math.abs(Math.cos(this.yaw)), sn = Math.abs(Math.sin(this.yaw));
    const L = this.size;
    return { w: (c * ex + sn * ez) * L, h: ey * L, d: (sn * ex + c * ez) * L };
  }
  get volume() {
    const [ex, ey, ez] = this.meta.ext || [1, 1, 1];
    return Math.max(1e-6, ex * ey * ez * 0.5) * this.size ** 3;
  }
  get density() {
    const base = this.meta.density;
    const f = FLOODS[this.key];
    return f ? base + (1150 - base) * clamp(this.flood, 0, 1) : base;
  }
  get mass() { return this.density * this.volume; }

  serialize() {
    const o = { key: this.key, body: this.body.id, s: this.s, y: this.y, vs: this.vs, vy: this.vy, ang: this.ang, scale: this.scale, flood: this.flood };
    const q = this.space;
    if (q) o.space = { ref: q.ref.id, x: q.x, y: q.y, vx: q.vx, vy: q.vy, angV: this.angV };
    return o;
  }
}

const wrap = (s, circ) => ((s % circ) + circ) % circ;

// ---------------------------------------------------------------------------
// Models in space. Above a world's air (or a little above an airless one) a
// model flies under the real gravity of every body, like a tiny moon; below
// that it is handed to the ground physics above (falling, air drag, heating,
// landing). Thrown hard enough from a small moon, it leaves for space.

/** Height (m) above which a model over `b` flies in space. */
export function spaceAlt(b, size = 1) {
  const R = b.radius;
  const top = b.atmo && hasGround(b) ? clamp(b.atmo.H * 12, 20e3, 150e3) : clamp(R * 0.02, 30, 20e3);
  return Math.max(top, size * 3);
}

const hasGround = hasSolidSurface;

/** Put a model into space at (x, y) relative to `ref` with velocity (vx, vy) relative to it. */
export function launchToSpace(m, ref, x, y, vx, vy) {
  m.space = { ref, x, y, vx, vy };
  m.grounded = false; m.sub = 0;
  m.body = ref;
}

/** A surface model (s, y, vs, vy over m.body) → in space, keeping its true motion. */
export function frameToSpace(m, sys) {
  const b = m.body, R = b.radius;
  const th = m.s / R + sys.planarAngle(b), r = R + m.y;
  const ux = Math.cos(th), uy = Math.sin(th);
  // Turning frame → inertial: v = v_frame + ω × r.
  const w = sys.planarSpin(b);
  const vt = m.vs * (r / R) + w * r;
  launchToSpace(m, b, ux * r, uy * r, ux * m.vy - uy * vt, uy * m.vy + ux * vt);
}

/** Keep s and y (where it is over its body) in step with its position in space. */
export function syncSpace(m, sys) {
  const q = m.space, b = q.ref, R = b.radius;
  const r = Math.hypot(q.x, q.y);
  const phi = Math.atan2(q.y, q.x) - sys.planarAngle(b);
  const circ = TAU * R;
  let s = wrap(phi * R, circ);
  s += Math.round((m.s - s) / circ) * circ; // stay on the same lap (no jump in the drawing)
  m.s = s; m.y = r - R;
}

/** Hand a model in space to the ground physics of body b (it has come down into the air). */
function spaceToFrame(m, sys, b, X, Y, VX, VY) {
  const px = X - b.x, py = Y - b.y, r = Math.hypot(px, py) || 1;
  const ux = px / r, uy = py / r;
  const w = sys.planarSpin(b);
  const vx = VX - b.vx + w * py, vy = VY - b.vy - w * px; // in the turning frame
  m.space = null;
  m.body = b;
  m.y = r - b.radius;
  const circ = TAU * b.radius;
  m.s = wrap((Math.atan2(py, px) - sys.planarAngle(b)) * b.radius, circ);
  m.vy = vx * ux + vy * uy;
  m.vs = (-vx * uy + vy * ux) * (b.radius / r);
  m.grounded = false;
}

/**
 * Fly the models in space for h seconds (the bodies have just moved h).
 * Returns models that fell into a world with no ground (burned up), as events.
 */
export function stepSpace(models, sys, h, events = null) {
  if (!(h > 0)) return;
  const bs = sys.bodies;
  for (const m of models) {
    const q = m.space;
    if (!q || m.held || m.frozen || m.dead || m.igniting) continue;
    if (!bs.includes(q.ref)) {
      // Its body is gone: carry on from where that body was.
      const near = bs.reduce((a, b) => (Math.hypot(b.x - q.ref.x, b.y - q.ref.y) < Math.hypot(a.x - q.ref.x, a.y - q.ref.y) ? b : a), bs[0]);
      if (!near) { m.dead = true; continue; }
      q.x += q.ref.x - near.x; q.y += q.ref.y - near.y; q.vx += q.ref.vx - near.vx; q.vy += q.ref.vy - near.vy;
      q.ref = near; m.body = near;
    }
    let left = h, guard = 0;
    while (left > 0 && guard++ < 1500) {
      const ref = q.ref;
      const X = ref.x + q.x, Y = ref.y + q.y;
      let ax = 0, ay = 0, dyn = Infinity, down = null, tGap = Infinity;
      const VXa = ref.vx + q.vx, VYa = ref.vy + q.vy;
      for (const b of bs) {
        const dx = b.x - X, dy = b.y - Y;
        const r2 = dx * dx + dy * dy, r = Math.sqrt(r2);
        // Fast through space: never step past a body (time to its surface, at the closing speed).
        const vr = Math.hypot(VXa - b.vx, VYa - b.vy);
        if (vr > 0) tGap = Math.min(tGap, Math.max(r - b.radius, m.size * 0.5 + 1) / vr);
        ax += (b.gm * dx) / (r2 * r); ay += (b.gm * dy) / (r2 * r);
        const d = (r2 * r) / b.gm;
        if (d < dyn) dyn = d;
        const reach = hasGround(b) ? spaceAlt(b, m.size) * 0.85 : m.meta.proc === 'core' && m.size / 2 >= 0.5 * b.radius ? m.size / 2 : 0;
        if (!down && r - b.radius < reach) down = b;
      }
      if (down) {
        const VX = ref.vx + q.vx, VY = ref.vy + q.vy;
        if (hasGround(down)) spaceToFrame(m, sys, down, X, Y, VX, VY);
        else if (m.meta.proc === 'core' && m.size / 2 >= 0.5 * down.radius) {
          // A stellar core at least half the size of the star (or giant) it meets
          // is not swallowed: the meeting sets it off, and it goes critical there.
          m.igniting = true;
          if (events) events.push({ m, ignite: down });
        } else { m.dead = true; if (events) events.push({ m, burned: down }); }
        break;
      }
      // Relative to its body, which itself is pulled by everything else.
      ax -= ref.ax || 0; ay -= ref.ay || 0;
      const hs = Math.min(left, 0.02 * Math.sqrt(dyn), 0.4 * tGap);
      q.vx += ax * hs; q.vy += ay * hs;
      q.x += q.vx * hs; q.y += q.vy * hs;
      left -= hs;
    }
    m.ang += m.angV * h;
    if (m.ang > Math.PI || m.ang < -Math.PI) m.ang -= TAU * Math.round(m.ang / TAU);
  }
}

/** Re-anchor models in space to the body whose pull they are under now, and update s and y. */
export function settleSpace(models, sys, hier) {
  for (const m of models) {
    const q = m.space;
    if (!q || m.dead) continue;
    const X = q.ref.x + q.x, Y = q.ref.y + q.y;
    const p = sys.primaryAt(X, Y, hier);
    if (p && p !== q.ref) {
      q.x = X - p.x; q.y = Y - p.y;
      q.vx += q.ref.vx - p.vx; q.vy += q.ref.vy - p.vy;
      q.ref = p; m.body = p;
    }
    syncSpace(m, sys);
  }
}

/** Advance every model by dt seconds of game time. */
export function stepModels(models, sys, dt, surfaceOf, events = null) {
  if (!(dt > 0)) return;
  for (const m of models) {
    const b = m.body;
    if (!sys.bodies.includes(b)) { m.dead = true; continue; }
    if (m.held || m.frozen || m.space) continue; // in your hand (it goes where your finger goes), caught in a rift, or in space
    // Flown up out of the air (thrown off a small moon, say): now it is in space.
    if (m.y > spaceAlt(b, m.size) && (m.vy > 0 || !m.grounded)) { frameToSpace(m, sys); continue; }
    const surf = surfaceOf(b);
    const R = b.radius;
    const circ = TAU * R;
    const g = b.gm / (R * R);
    const oc = oceanOf(surf);
    const { w, h: H, d: D } = m.dims();
    const bedAt = (s) => surf.heightAt(wrap(s, circ) / R, Math.max(0.6, w / 8));
    // Fast time warp: what rests or floats settles where it is instead of
    // bobbing. Something flying (thrown, falling, sliding) is still stepped
    // finely, so it flies, lands and hits exactly as it would at 1×.
    const moving = !m.grounded || Math.abs(m.vs) > 0.05 || Math.abs(m.vy) > 0.05;
    if (dt > 0.3 && (!moving || m.sub > 0 || dt > 60)) {
      const sea = oc ? oc.etaAt(wrap(m.s, circ), sys.t) : null;
      const bed = Math.max(bedAt(m.s - w / 2), bedAt(m.s), bedAt(m.s + w / 2));
      if (sea && sea.wet && sea.eta > bed) {
        if (FLOODS[m.key] && m.density < WATER_DENSITY) m.flood += dt / FLOODS[m.key];
        const draft = H * clamp(m.density / WATER_DENSITY, 0, 1);
        m.y = m.density < WATER_DENSITY ? Math.max(bed, sea.eta - draft) : bed;
        m.sub = clamp((sea.eta - m.y) / H, 0, 1);
      } else m.y = Math.max(m.y - g * dt * dt, bed);
      m.vs = 0; m.vy = 0; m.angV = 0;
      continue;
    }
    const n = Math.min(dt > 0.3 ? 1500 : 12, Math.ceil(dt / 0.02));
    const h = dt / n;
    for (let k = 0; k < n; k++) {
      const sw = wrap(m.s, circ);
      const sea = oc ? oc.etaAt(sw, sys.t) : null;
      const top = sea && sea.wet ? sea.eta : -Infinity;
      const sub = clamp((top - m.y) / H, 0, 1);
      const mass = m.mass;
      let as = 0, ay = -g;
      let fs = 0, fy = 0, ks = 0, ky = 0;
      if (sub > 0) {
        // Archimedes.
        ay += (WATER_DENSITY * m.volume * sub * g) / mass;
        const [fh, fv] = oc.flowAt(sw, sys.t, Math.max(0, top - m.y - H / 2));
        fs = fh; fy = fv; // the water's own motion (waves)
        const vrs = m.vs - fs, vry = m.vy - fy;
        // Quadratic drag (Cd ≈ 1) plus a little wave-making damping.
        ks = (0.5 * WATER_DENSITY * 1.0 * H * D * sub * Math.abs(vrs)) / mass + 0.3 * sub;
        ky = (0.5 * WATER_DENSITY * 1.0 * w * D * Math.abs(vry)) / mass + 0.8 * sub;
        // One splash as it goes in (its own crater mustn't count as leaving the water).
        if (m.sub === 0 && m.vy < -2 && !(m.splashT > 0)) { oc.splash(sw, Math.max(w * 0.6, 0.5), -m.vy, mass); m.splashT = 2; if (events) events.push({ m, splash: true, s: m.s, y: m.y, v: -m.vy }); }
        if (FLOODS[m.key] && sub > 0.25) m.flood += h / FLOODS[m.key];
      }
      m.sub = sub;
      if (m.splashT > 0) m.splashT -= h;
      m.vs += as * h; m.vy += ay * h;
      // Air: quadratic drag (Cd ≈ 1) on its side or underside, and heating
      // when it flies fast (stagnation temperature v²/2cp, as a meteor).
      if (b.atmo && sub < 1) {
        const rho = airDensity(b, Math.max(0, m.y + H / 2));
        if (rho > 1e-6) {
          const sp = Math.hypot(m.vs, m.vy);
          const kA = (0.5 * rho * sp * (1 - sub)) / mass;
          m.vs /= 1 + kA * H * D * h;
          m.vy /= 1 + kA * w * D * h;
          if (sp > 400) m.aeroT = Math.max(m.aeroT || 0, Math.min(1.6, Math.min(Math.sqrt(Math.sqrt((rho * sp * sp * sp) / 1.8e-6)), (sp * sp) / 2010) / 1000) * Math.min(1, rho / 0.05));
        }
      }
      if (ks > 0) m.vs = fs + (m.vs - fs) / (1 + ks * h);
      if (ky > 0) m.vy = fy + (m.vy - fy) / (1 + ky * h);
      m.s += m.vs * h;
      m.y += m.vy * h;
      // Ground (or sea bed) under its footprint.
      const b0 = bedAt(m.s - w / 2), b1 = bedAt(m.s), b2 = bedAt(m.s + w / 2);
      const bed = Math.max(b0, b1, b2);
      let target = m.ang, rate = 0;
      if (m.y <= bed) {
        m.y = bed;
        // Globe Playground's toss rules: a real hit (faster than about 0.6 × its
        // size per second) bounces back 35 % (3 % in water), keeps 80 % of its
        // sideways speed and 70 % of its spin, and makes an impact.
        const impact = -m.vy;
        const wet = sub > 0.3;
        if (impact > Math.max(0.12 * g, Math.min(0.6 * m.size, 6))) {
          if (events) events.push({ m, s: m.s, y: bed, v: impact, wet });
          m.vy = impact * (wet ? 0.03 : 0.35);
          m.vs *= wet ? 0.5 : 0.8;
          m.angV *= wet ? 0.4 : 0.7;
        } else if (m.vy < 0) m.vy = 0;
        // Sliding along the ground: friction and the spin die away, and it
        // tips back onto its base (onto the slope under it).
        const f = Math.exp(-(wet ? 9 : 3.5) * h);
        m.vs *= f;
        m.angV *= Math.exp(-2.5 * h);
        m.grounded = m.vy <= 0;
        target = Math.atan2(-(b2 - b0), w);
        rate = Math.abs(m.vs) < 0.35 * m.size && Math.abs(m.angV) < 0.6 ? 10 : 3;
      } else {
        m.grounded = false;
        if (sub > 0 && sub < 1) {
          // Riding the waves: tip with the water surface under it.
          const e0 = oc.etaAt(wrap(m.s - w / 2, circ), sys.t), e2 = oc.etaAt(wrap(m.s + w / 2, circ), sys.t);
          if (e0.wet && e2.wet) { target = Math.atan2(-(e2.eta - e0.eta), w); rate = 2; }
          m.angV *= Math.exp(-1.5 * h);
        }
        // (In the air it tumbles freely.)
      }
      m.ang += m.angV * h;
      if (rate) {
        // Turn the short way round to the resting tilt.
        let d = (target - m.ang) % TAU;
        if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
        m.ang += d * (1 - Math.exp(-rate * h));
      }
      if (m.ang > Math.PI || m.ang < -Math.PI) m.ang -= TAU * Math.round(m.ang / TAU);
    }
  }
  for (let i = models.length - 1; i >= 0; i--) if (models[i].dead) models.splice(i, 1);
  collide(models);
}

/**
 * Models bump into each other along the ground: where two overlap, they are
 * pushed apart (the lighter one moves more) and trade momentum in a
 * partly elastic knock (a car rolling into a house bounces back; the house barely moves).
 */
function collide(models) {
  const n = models.length;
  if (n < 2) return;
  const box = models.map((m) => { const d = m.dims(); return { w: d.w, h: d.h }; });
  for (let i = 0; i < n; i++) {
    const a = models[i];
    if (a.held || a.frozen) continue;
    for (let j = i + 1; j < n; j++) {
      const b = models[j];
      if (b.held || b.frozen || b.body !== a.body) continue;
      const ds = b.s - a.s;
      const gap = (box[i].w + box[j].w) / 2 - Math.abs(ds);
      if (gap <= 0) continue;
      // Side by side in height too?
      if (a.y > b.y + box[j].h * 0.9 || b.y > a.y + box[i].h * 0.9) continue;
      const ma = a.mass, mb = b.mass, sum = ma + mb;
      const dir = ds >= 0 ? 1 : -1;
      // Separate (a little at a time, so stacks don't explode).
      const push = Math.min(gap, 0.5 + gap * 0.5);
      a.s -= dir * push * (mb / sum);
      b.s += dir * push * (ma / sum);
      // Closing speed along s: knock them (a partly elastic knock).
      const vrel = (b.vs - a.vs) * dir;
      if (vrel < 0) {
        const e = 0.2;
        const jn = ((1 + e) * vrel) / (1 / ma + 1 / mb);
        a.vs += (dir * jn) / ma;
        b.vs -= (dir * jn) / mb;
        // A hard knock rocks them.
        const hit = Math.min(6, -vrel * 0.15);
        a.angV -= dir * hit * (mb / sum); b.angV += dir * hit * (ma / sum);
      }
    }
  }
}
