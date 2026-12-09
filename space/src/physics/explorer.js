// Solar Sandbox: Space — the astronaut.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// The explorer is a 100 kg astronaut with a jetpack. Its position is kept
// relative to the centre of its "home" world (the body whose sphere of
// influence it is in), which keeps metre-level precision while that world
// races round the Sun at tens of km/s. The home world's gravity is exact,
// GM/r²; every other body adds its tidal pull (its pull on the astronaut
// minus its pull on the home world).
//
// On the ground the astronaut turns with the planet (465 m/s at Earth's
// equator). In the air it feels drag from air that turns with the planet,
// ½ρv²·Cd(M)·A, with the drag coefficient rising through the sound barrier.
//
// Reentry heating: the stagnation-point flux of the Sutton–Graves relation
// (q = k √(ρ/Rn) v³, k set by the gas) heats the suit's outer skin, which
// radiates the heat away (εσT⁴). The hot-wall correction scales the flux by
// how far the skin is below the stagnation temperature T₀ = T + v²/2cp, so
// slow flight never heats you above the air, and hot air (Venus, deep inside
// a giant) heats you to its own temperature. A spacesuit's outer layers char
// at about 700 K; the dive suit never fails.

import { G0, TAU, clamp } from '../core/units.js';
import { oceanOf, WATER_DENSITY } from '../world/ocean.js';
import { Surface, airDensity, airPressure, airTemp, atmosphereTop, gasProps, hasSolidSurface, isFluidWorld, interiorAt, soundSpeed } from '../world/terrain.js';

export const MASS = 100; // kg, astronaut + suit + jetpack
// Drag coefficient × frontal area, subsonic: a 100 kg skydiver belly-down
// falls at a terminal speed of √(2mg/ρCdA) ≈ 54 m/s at sea level.
export const CDA = 0.55; // m²
export const WALK = 1.6; // m/s
export const SWIM = 0.8; // m/s
export const JUMP = 3.2; // m/s take-off speed: 0.5 m on Earth, 3.2 m on the Moon
export const NOSE = 0.4; // m, effective nose radius for heating
export const CRUSH_PA = 1e7; // 100 bar: the suit gives way
export const BURN_K = 700; // K: the outer suit layers char and burn through
export const SKIN_C = 1.5e4; // J/K, heat capacity of the outer suit layers
export const HEATED_AREA = 0.5; // m² facing the flow
export const RADIATING_AREA = 2; // m²
export const EMISSIVITY = 0.85;
const SIGMA = 5.670374e-8;
const SKIN_REST = 290; // K: suit cooling holds the skin here in vacuum

/**
 * Drag coefficient multiplier against Mach number for a blunt body: flat
 * below M 0.6, the transonic drag rise to a peak at M 1, easing to the
 * hypersonic plateau (~1.3×) above M 5.
 */
export function machDrag(M) {
  if (!(M > 0.6)) return 1;
  if (M < 1) return 1 + 0.6 * ((M - 0.6) / 0.4) ** 2;
  if (M < 1.5) return 1.6 - 0.15 * ((M - 1) / 0.5);
  if (M < 5) return 1.45 - 0.15 * ((M - 1.5) / 3.5);
  return 1.3;
}
export const BODY_DENSITY = 700; // kg/m³: astronaut + suit + pack (100 kg in ~0.14 m³)
// In water: the air-filled spacesuit floats high; the dive suit carries
// weights and sinks slowly (you walk on the sea bed and swim up).
export const SUIT_DENSITY = { real: 700, tough: 1080 };
export const HEIGHT = 1.8; // m, feet to head
const SWIM_FORCE = 140; // N, arm and leg strokes
const WATER_CDA = 0.3; // m², a body moving through water (feet or head first goes deeper than a flop)

export const ENGINES = {
  jetpack: { label: 'Jetpack', thrust: 15 }, // m/s² (≈1.5 g)
  rocket: { label: 'Rocket', thrust: 40 }, // m/s² (≈4 g): enough to reach orbit
};

const surfaces = new WeakMap();

/** One Surface per body, built on first use. */
export function surfaceOf(body) {
  let s = surfaces.get(body);
  if (!s || s.R !== body.radius || s.rev !== (body.rev || 0)) {
    s = new Surface(body);
    s.rev = body.rev || 0;
    surfaces.set(body, s);
  }
  return s;
}

export class Explorer {
  constructor(sys) {
    this.sys = sys;
    this.home = null;
    this.px = 0; this.py = 0; // inertial position relative to home centre, m
    this.vx = 0; this.vy = 0; // inertial velocity relative to home, m/s
    this.grounded = false;
    this.phiB = 0; // body-fixed angle while on the ground
    this.attitude = 0; // jetpack tilt from local up, rad (+ = clockwise)
    this.engine = 'jetpack';
    // 'tough': an indestructible dive suit; 'real': a spacesuit that burns and crushes.
    this.suit = 'tough';
    this.input = { left: false, right: false, thrust: false, jump: false };
    this.tx = 0; this.ty = 0; // tidal acceleration from other bodies
    this.skinT = SKIN_REST; // K, outer suit layer
    this.heatFlux = 0; // W/m² at the stagnation point
    this.mach = 0;
    this.gForce = 1;
    this.facing = 1;
    this.walkPhase = 0;
    this.inWater = false;
    // Water around you: depth of your feet below the surface and how much of you is under.
    this.water = { sub: 0, depth: 0, surface: 0, sea: false };
    this.messages = [];
    this.lastSolid = null;
    this.alive = true;
  }

  get x() { return this.home.x + this.px; }
  get y() { return this.home.y + this.py; }
  get r() { return Math.hypot(this.px, this.py); }
  /** Inertial angle of the astronaut around its home world. */
  get theta() { return Math.atan2(this.py, this.px); }

  /** Heat load as a fraction of the burn-through temperature (0 = rest, 1 = burns). */
  get heat() { return Math.max(0, (this.skinT - SKIN_REST) / (BURN_K - SKIN_REST)); }
  set heat(f) { this.skinT = SKIN_REST + f * (BURN_K - SKIN_REST); }

  say(text, kind = 'info') {
    this.messages.push({ text, kind });
  }

  /** Ground height (m above mean radius) under body-fixed angle phi. */
  groundAt(phi, body = this.home) {
    if (!hasSolidSurface(body)) return -Infinity;
    const s = surfaceOf(body);
    return s.heightAt(phi);
  }

  /** Height of the surface you see: the ground, or sea level over the sea. */
  surfaceAt(phi, body = this.home) {
    const h = this.groundAt(phi, body);
    return surfaceOf(body).sea ? Math.max(h, 0) : h;
  }

  get density() { return SUIT_DENSITY[this.suit] || BODY_DENSITY; }

  /** Arc position (m, body-fixed, 0…circumference) under the astronaut. */
  arcS() {
    const b = this.home;
    const phi = Math.atan2(this.py, this.px) - this.sys.planarAngle(b);
    return (((phi % TAU) + TAU) % TAU) * b.radius;
  }

  /** The sea at the astronaut (null on dry worlds). */
  oceanHere() {
    const b = this.home;
    if (!b || !hasSolidSurface(b)) return null;
    return oceanOf(surfaceOf(b));
  }

  /** Stand on `body` at body-fixed angle phi. */
  land(body, phi) {
    this.home = body;
    // Put down over the sea: float at the surface (or sink, in the dive suit).
    if (hasSolidSurface(body) && surfaceOf(body).sea && surfaceOf(body).heightAt(phi) < -0.5 && this.density < WATER_DENSITY) {
      this.grounded = false;
      this.attitude = 0;
      this.heat = 0;
      const r = body.radius - HEIGHT * (this.density / WATER_DENSITY) * 0.8;
      const th = phi + this.sys.planarAngle(body), w = this.sys.planarSpin(body);
      this.px = r * Math.cos(th); this.py = r * Math.sin(th);
      this.vx = -w * this.py; this.vy = w * this.px;
      this.lastSolid = body;
      return;
    }
    this.grounded = true;
    this.phiB = phi;
    this.attitude = 0;
    this.heat = 0;
    if (hasSolidSurface(body)) this.lastSolid = body;
    this.placeOnGround();
  }

  /** Put the astronaut in a circular orbit `alt` metres above `body`. */
  orbit(body, alt, angle = 0) {
    this.home = body;
    this.grounded = false;
    const r = body.radius + alt;
    const v = Math.sqrt(body.gm / r);
    this.px = r * Math.cos(angle); this.py = r * Math.sin(angle);
    this.vx = -v * Math.sin(angle); this.vy = v * Math.cos(angle);
    this.heat = 0;
  }

  planar() { return this.sys.planarSpin(this.home); }

  placeOnGround() {
    const b = this.home;
    const h = this.groundAt(this.phiB);
    const s = surfaceOf(b);
    this.inWater = s.sea && s.heightAt(this.phiB) < 0;
    const rg = b.radius + h;
    const th = this.phiB + this.sys.planarAngle(b);
    const w = this.planar();
    this.px = rg * Math.cos(th); this.py = rg * Math.sin(th);
    this.vx = -w * this.py; this.vy = w * this.px;
  }

  /** Local "up" unit vector. */
  up() {
    const r = this.r || 1;
    return [this.px / r, this.py / r];
  }

  altitude() {
    const b = this.home;
    const phi = this.theta - this.sys.planarAngle(b);
    const g = this.surfaceAt(phi);
    return this.r - b.radius - (Number.isFinite(g) ? g : 0);
  }

  /** Height above the mean radius (above the 1-bar level for giants). */
  heightAboveDatum() {
    return this.r - this.home.radius;
  }

  /** Called once per system step with the bodies at their new positions. */
  updateTides() {
    const h = this.home;
    const ex = this.x, ey = this.y;
    let tx = 0, ty = 0;
    for (const b of this.sys.bodies) {
      if (b === h) continue;
      const dx = b.x - ex, dy = b.y - ey;
      const d2 = dx * dx + dy * dy;
      const d3 = d2 * Math.sqrt(d2);
      const Dx = b.x - h.x, Dy = b.y - h.y;
      const D2 = Dx * Dx + Dy * Dy;
      const D3 = D2 * Math.sqrt(D2);
      tx += b.gm * (dx / d3 - Dx / D3);
      ty += b.gm * (dy / d3 - Dy / D3);
    }
    this.tx = tx; this.ty = ty;
  }

  /** Largest stable explorer step at the current state. */
  maxStep() {
    if (this.grounded || this.held) return Infinity;
    const r = this.r;
    const b = this.home;
    const orbitStep = 0.002 * TAU * Math.sqrt((r * r * r) / b.gm);
    const alt = r - b.radius;
    const thrusting = this.input.thrust || this.input.left || this.input.right;
    // Deep inside a giant you sink slowly through thick fluid: big steps are
    // fine there (drag is solved implicitly), or a dive would take hours.
    if (isFluidWorld(b) && alt < -20000 && !thrusting) {
      const w = this.sys.planarSpin(b);
      const v = Math.hypot(this.vx + w * this.py, this.vy - w * this.px);
      return clamp((0.002 * -alt) / Math.max(v, 1), 1 / 60, 30);
    }
    if (thrusting) return Math.min(1 / 60, orbitStep);
    // At, in or just above the sea: buoyancy bobs you every second or two,
    // and the surface must be met at the moment you hit it, not a step later.
    if (alt < 60 && hasSolidSurface(b) && surfaceOf(b).sea && (this.water.sea || this.groundAt(Math.atan2(this.py, this.px) - this.sys.planarAngle(b)) < 0)) return Math.min(1 / 60, orbitStep);
    const top = atmosphereTop(b);
    if (alt < 20000 || alt < top) {
      // Near the ground or in the air: move at most a few percent of the
      // height (and a tenth of a scale height) per step, so the ground is
      // never skipped and the air density barely changes within a step.
      // Drag and heating are integrated implicitly, so this stays stable.
      const w = this.planar();
      const v = Math.hypot(this.vx + w * this.py, this.vy - w * this.px);
      let len = Math.max(2, 0.05 * Math.max(alt, 0));
      if (b.atmo) len = Math.min(len, Math.max(2, 0.1 * b.atmo.H));
      // From rest, gravity alone covers len in √(2·len/g): don't let a slow start take a giant step.
      const fall = Math.sqrt((2 * len * r * r) / b.gm);
      return Math.min(orbitStep, fall, clamp(len / Math.max(v, 1e-3), 1 / 240, 2));
    }
    return Math.max(1 / 60, orbitStep);
  }

  /** Advance by dt seconds of game time. realDt guards walking at high warp. */
  advance(dt, realDt = dt) {
    if (!this.home || !this.alive || this.held) return;
    if (this.grounded) {
      this.stepGround(dt, realDt);
      return;
    }
    // Floating idle at high time warp: ride the sea instead of integrating
    // thousands of bobs per frame.
    const inp = this.input;
    if (dt > 0.25 && this.water.sub > 0.2 && !inp.left && !inp.right && !inp.thrust && !inp.jump && this.floatIdle(dt)) return;
    const hMax = this.maxStep();
    const n = Math.min(100000, Math.ceil(dt / hMax));
    const h = dt / n;
    for (let i = 0; i < n && !this.grounded && this.alive; i++) this.stepFlight(h);
    if (this.grounded) this.stepGround(0, 0);
  }

  stepGround(dt, realDt) {
    const b = this.home;
    const inp = this.input;
    const s = surfaceOf(b);
    const g = b.gm / (b.radius * b.radius);
    let dir = 0;
    if (inp.left) dir -= 1;
    if (inp.right) dir += 1;
    if (dir && realDt > 0) {
      // Walk only for the real-time share of the step so time warp does not
      // turn a stroll into a sprint.
      const walkT = Math.min(dt, realDt);
      const slope = s.slopeAt(this.phiB);
      const uphill = -Math.sin(slope) * dir; // >0 when climbing (right = toward lower φ)
      const speed = (this.inWater ? SWIM : WALK) * clamp(1 - uphill * 1.2, 0.25, 1.4);
      // Screen-right is clockwise (−φ) when standing on top of the world.
      this.phiB -= (dir * speed * walkT) / (b.radius + Math.max(0, this.groundAt(this.phiB)));
      this.facing = dir;
      this.walkPhase += speed * walkT * 2.5;
    }
    this.placeOnGround();
    this.gForce = g / G0;
    // Under water in a buoyant suit you float up off the sea bed.
    if (this.inWater && this.density < WATER_DENSITY) {
      const oc = this.oceanHere();
      const sea = oc ? oc.etaAt(this.arcS(), this.sys.t) : null;
      if (sea && sea.wet && sea.eta - this.groundAt(this.phiB) > HEIGHT * 0.5) { this.grounded = false; this.lift(); return; }
    }
    if (inp.jump) {
      inp.jump = false;
      const slope = s.slopeAt(this.phiB);
      const [ux, uy] = this.up();
      // Jump along the ground normal, tipped forward a little when moving.
      const ang = slope + dir * 0.25; // clockwise from up
      const c = Math.cos(ang), sn = Math.sin(ang);
      const nx = ux * c + uy * sn, ny = -ux * sn + uy * c;
      this.vx += nx * JUMP; this.vy += ny * JUMP;
      this.grounded = false;
      this.lift();
    } else if (inp.thrust) {
      this.grounded = false;
      this.lift();
    }
  }

  /**
   * Rest at the surface, or sink at the terminal speed through water, for dt
   * seconds without integrating every bob (high time warp).
   */
  floatIdle(dt) {
    const b = this.home, oc = this.oceanHere();
    if (!oc) return false;
    const w = this.planar();
    const vr = Math.hypot(this.vx + w * this.py, this.vy - w * this.px);
    if (vr > 4) return false;
    // The clock has already moved on by dt: he turns with the world (and the sea) to where it is now.
    const th = Math.atan2(this.py, this.px) + w * dt;
    const phi = th - this.sys.planarAngle(b);
    const put = (y, vDown = 0) => {
      const r = b.radius + y;
      this.px = r * Math.cos(th); this.py = r * Math.sin(th);
      this.vx = -w * this.py - vDown * Math.cos(th); this.vy = w * this.px - vDown * Math.sin(th);
    };
    if (this.density >= WATER_DENSITY) {
      // Only once fully under: until then the real physics carries him in.
      if (this.water.sub < 0.99) return false;
      // Heavier than water: sink at the speed where drag balances weight minus buoyancy.
      const g = b.gm / (b.radius * b.radius);
      const vt = Math.sqrt((2 * MASS * g * (1 - WATER_DENSITY / this.density)) / (WATER_DENSITY * WATER_CDA));
      const y = this.r - b.radius - vt * dt;
      if (y <= this.groundAt(phi)) {
        this.phiB = phi;
        this.grounded = true;
        this.placeOnGround();
      } else put(y, vt);
      return true;
    }
    const C = TAU * b.radius;
    const sea = oc.etaAt((((phi / TAU) % 1 + 1) % 1) * C, this.sys.t);
    if (!sea.wet) return false;
    put(sea.eta - HEIGHT * (this.density / WATER_DENSITY) * 0.8);
    this.water.sub = this.density / WATER_DENSITY * 0.8;
    return true;
  }

  lift() {
    // Nudge clear of the ground so the first flight step does not re-land.
    const [ux, uy] = this.up();
    this.px += ux * 0.02; this.py += uy * 0.02;
  }

  stepFlight(h) {
    const b = this.home;
    const inp = this.input;
    const r2 = this.px * this.px + this.py * this.py;
    const r = Math.sqrt(r2);
    const ux = this.px / r, uy = this.py / r;
    // Gravity of the home world, exact, plus tides from everything else.
    // Inside a giant only the mass below you pulls (see interiorAt).
    const fluid = isFluidWorld(b);
    const inner = fluid && r < b.radius ? interiorAt(b, r) : null;
    const gr = inner ? inner.g : b.gm / r2;
    // Deep in a giant, integrate in the frame turning with it (big steps stay exact).
    const deepFluid = fluid && r - b.radius < -20000;
    let ax = -gr * ux + this.tx;
    let ay = -gr * uy + this.ty;
    let fx = 0, fy = 0; // non-gravitational acceleration (what you feel)
    // Steering: left/right tilt the jetpack.
    const turn = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    if (turn) this.attitude = clamp(this.attitude + turn * 1.6 * Math.min(h, 1 / 30), -Math.PI, Math.PI);
    if (inp.thrust) {
      const T = ENGINES[this.engine].thrust;
      const c = Math.cos(this.attitude), s = Math.sin(this.attitude);
      // Rotate "up" clockwise by attitude.
      fx += T * (ux * c + uy * s);
      fy += T * (-ux * s + uy * c);
    }
    // Air that turns with the planet.
    const alt = r - b.radius;
    let rho = 0;
    const tough = this.suit === 'tough';
    this.depthInfo = inner;
    if (b.atmo && alt < atmosphereTop(b)) {
      rho = inner ? inner.rho : airDensity(b, alt);
      const w = this.planar();
      const rvx = this.vx + w * this.py;
      const rvy = this.vy - w * this.px;
      const vr = Math.hypot(rvx, rvy);
      // Buoyancy: deep in a giant the fluid gets as dense as you are, and you float.
      const buoy = (rho / BODY_DENSITY) * gr;
      fx += buoy * ux; fy += buoy * uy;
      const cs = inner ? 0 : soundSpeed(b, alt);
      this.mach = cs > 0 ? vr / cs : 0;
      if (vr > 0 && !deepFluid) {
        // Drag, solved implicitly so it stays stable in thick fluid and big
        // steps: you settle to terminal speed instead of overshooting it.
        const k = (0.5 * rho * vr * CDA * machDrag(this.mach)) / MASS;
        const nx = rvx + (ax + fx) * h, ny = rvy + (ay + fy) * h;
        fx -= (k * nx) / (1 + k * h); fy -= (k * ny) / (1 + k * h);
      }
      if (!tough && b.kind !== 'rocky' && b.kind !== 'icy' && airPressure(b, alt) > CRUSH_PA) {
        return this.die(`Crushed at ${Math.round(airPressure(b, alt) / 1e5)} bar inside ${b.name}`);
      }
      this.heatSkin(h, rho, vr, inner ? inner.T : airTemp(b, alt), gasProps(b));
    } else {
      this.heatFlux = 0; this.mach = 0;
      this.heatSkin(h, 0, 0, SKIN_REST, null);
    }
    if (!tough && this.skinT > BURN_K) {
      const T = inner ? inner.T : b.atmo && alt < atmosphereTop(b) ? airTemp(b, alt) : 0;
      return this.die(T > BURN_K
        ? `Cooked by ${Math.round(T - 273)} °C air inside ${b.name}`
        : `Burned up entering ${b.name}'s atmosphere`);
    }
    // (The dive suit survives even a star; a real spacesuit is gone at its surface.)
    if (!tough && b.kind === 'star' && alt < 0) return this.die(`Vaporised by ${b.name}`);
    if (deepFluid) {
      // Rotating frame: centrifugal and Coriolis terms, implicit drag on the
      // velocity relative to the fluid, then turn the frame by ω h.
      const w = this.planar();
      const rvx = this.vx + w * this.py, rvy = this.vy - w * this.px;
      const cx = w * w * this.px + 2 * w * rvy, cy = w * w * this.py - 2 * w * rvx;
      const vr = Math.hypot(rvx, rvy);
      const k = (0.5 * rho * vr * CDA) / MASS;
      const fvx = rvx + (ax + fx + cx) * h, fvy = rvy + (ay + fy + cy) * h;
      const nvx = fvx / (1 + k * h), nvy = fvy / (1 + k * h);
      fx += (nvx - fvx) / h; fy += (nvy - fvy) / h;
      const x = this.px + nvx * h, y = this.py + nvy * h;
      const c = Math.cos(w * h), sn = Math.sin(w * h);
      this.px = x * c - y * sn; this.py = x * sn + y * c;
      const qx = nvx * c - nvy * sn, qy = nvx * sn + nvy * c;
      this.vx = qx - w * this.py; this.vy = qy + w * this.px;
      this.gForce = Math.hypot(fx, fy) / G0;
      this.facing = turn || this.facing;
      this.clampCore();
      return;
    }
    // The sea: buoyancy, water drag (moving with the waves), swimming, splashes.
    const wat = this.water;
    wat.sea = false; wat.sub = 0;
    const oc = alt < 60 ? this.oceanHere() : null;
    if (oc) {
      const sS = this.arcS();
      const sea = oc.etaAt(sS, this.sys.t);
      if (sea.wet) {
        wat.sea = true;
        const top = sea.eta;
        wat.surface = top;
        const y = r - b.radius; // feet height above sea level
        const sub = clamp((top - y) / HEIGHT, 0, 1);
        wat.depth = top - y;
        const wasSub = this._sub || 0;
        if (sub > 0) {
          wat.sub = sub;
          // Archimedes: the water you push aside pushes you up.
          const vol = MASS / this.density;
          const fb = (sub * vol * WATER_DENSITY * gr) / MASS;
          fx += fb * ux; fy += fb * uy;
          // Water velocity here: the ground's turning plus the waves' orbital motion.
          const w = this.planar();
          const [fh, fv] = oc.flowAt(sS, this.sys.t, Math.max(0, top - y - HEIGHT / 2));
          const tx = -uy, ty = ux; // +s direction (anticlockwise)
          const wvx = -w * this.py + tx * fh + ux * fv, wvy = w * this.px + ty * fh + uy * fv;
          const rvx = this.vx - wvx, rvy = this.vy - wvy;
          const vr = Math.hypot(rvx, rvy);
          // Hitting the water hard hurts like hitting the ground.
          const vn = -(rvx * ux + rvy * uy);
          // (Once per entry: the splash's own crater must not count as leaving the water.)
          if (wasSub === 0 && vn > 3 && !(this.sys.t - (this._splashAt ?? -1e9) < 1.5)) {
            this._splashAt = this.sys.t;
            oc.splash(sS, 1.2, vn, MASS);
            if (vn > 60) this.say(`Hit the water at ${Math.round(vn)} m/s: like hitting concrete`, 'bad');
            else if (vn > 25) this.say(`Belly flop! ${Math.round(vn)} m/s into the water`, 'warn');
            else if (vn > 8) this.say(`Splash! ${vn.toFixed(0)} m/s`, 'info');
          }
          if (vr > 0) {
            const k = (0.5 * WATER_DENSITY * vr * WATER_CDA * sub) / MASS;
            const nx = rvx + (ax + fx) * h, ny = rvy + (ay + fy) * h;
            fx -= (k * nx) / (1 + k * h); fy -= (k * ny) / (1 + k * h);
          }
          // Swimming: strokes along the surface, a kick to go up.
          if (sub > 0.3 && !inp.thrust) {
            if (turn) { fx += (tx * -turn * SWIM_FORCE) / MASS; fy += (ty * -turn * SWIM_FORCE) / MASS; this.facing = turn; this.walkPhase += h * 3; }
            if (inp.jump) { inp.jump = false; this.vx += ux * 1.6; this.vy += uy * 1.6; }
          }
          if (Math.random() < h * 0.4 * sub && vr > 1.5) oc.drop(sS, top, (Math.random() - 0.5) * 2, 0.5 + Math.random(), 0.02);
        }
        this._sub = sub;
      } else this._sub = 0;
    } else this._sub = 0;
    this.vx += (ax + fx) * h;
    this.vy += (ay + fy) * h;
    this.px += this.vx * h;
    this.py += this.vy * h;
    this.gForce = Math.hypot(fx, fy) / G0;
    if (fluid) this.clampCore();
    this.facing = turn || this.facing;
    // Ground contact.
    if (hasSolidSurface(b)) {
      const phi = Math.atan2(this.py, this.px) - this.sys.planarAngle(b);
      const gh = this.groundAt(phi);
      const rg = b.radius + gh;
      const rn = Math.hypot(this.px, this.py);
      if (rn <= rg) {
        const w = this.planar();
        const gvx = -w * this.py, gvy = w * this.px;
        const nx = this.px / rn, ny = this.py / rn;
        const vn = (this.vx - gvx) * nx + (this.vy - gvy) * ny;
        const impact = Math.abs(Math.min(0, vn));
        const tv = Math.hypot(this.vx - gvx, this.vy - gvy);
        if (inp.thrust && vn > -0.5 && fx * nx + fy * ny > gr) {
          // Thrusting upwards off the ground: just sit on it this step.
          this.px = nx * rg; this.py = ny * rg;
          this.vx = gvx + (vn > 0 ? vn * nx : 0); this.vy = gvy + (vn > 0 ? vn * ny : 0);
          return;
        }
        this.phiB = phi;
        this.grounded = true;
        this.attitude = 0;
        if (impact > 60 || tv > 120) {
          this.say(`Crashed into ${b.name} at ${Math.round(Math.max(impact, tv))} m/s`, 'bad');
        } else if (impact > 12) {
          this.say(`Hard landing: ${impact.toFixed(0)} m/s`, 'warn');
        }
        this.lastSolid = b;
        this.placeOnGround();
      }
    }
  }

  /**
   * Advance the outer-skin temperature by h seconds. Heat in: Sutton–Graves
   * stagnation flux with a hot-wall correction, as a heat-transfer
   * coefficient times (T₀ − T). Heat out: radiation to the surroundings.
   * Linearised about the current temperature and solved exactly, so any
   * step size is stable.
   */
  heatSkin(h, rho, vr, Tair, gas) {
    let hc = 0, T0 = Tair;
    if (gas && rho > 0) {
      // q_SG = k√(ρ/Rn) v³ = hc (T₀ − T_air), with T₀ − T_air = v²/2cp.
      hc = gas.kSG * Math.sqrt(rho / NOSE) * vr * 2 * gas.cp;
      // Still air: natural convection, a few W/m²K at sea level.
      hc += 4 * Math.sqrt(rho / 1.225);
      T0 = Tair + (vr * vr) / (2 * gas.cp);
      this.heatFlux = gas.kSG * Math.sqrt(rho / NOSE) * vr * vr * vr;
    }
    // Radiate to the air around you, or to space (the suit's cooling keeps
    // you near SKIN_REST there).
    const Tenv = gas && rho > 1e-4 ? Tair : SKIN_REST;
    const er = EMISSIVITY * SIGMA * RADIATING_AREA;
    let left = h;
    for (let i = 0; i < 64 && left > 0; i++) {
      const T = this.skinT;
      const f = hc * HEATED_AREA * (T0 - T) - er * (T ** 4 - Tenv ** 4);
      const dfdT = -hc * HEATED_AREA - 4 * er * T ** 3; // < 0
      const lam = -dfdT / SKIN_C;
      // Sub-steps of at most ~0.3 time constants keep the linearisation honest.
      const dt = i === 63 ? left : Math.min(left, 0.3 / lam);
      // T' ≈ f + f'(T − Tn): the exact solution of the linear ODE.
      const Teq = T + f / -dfdT;
      this.skinT = Math.max(2.7, Teq + (T - Teq) * Math.exp(-lam * dt));
      left -= dt;
    }
    if (this.suit === 'tough') this.skinT = Math.min(this.skinT, 2500);
  }

  /** The very centre of a giant: nowhere further to sink. */
  clampCore() {
    const b = this.home;
    const rn = Math.hypot(this.px, this.py), rc = b.radius * 0.02;
    if (rn >= rc) return;
    const k = rc / Math.max(rn, 1e-9);
    this.px *= k; this.py *= k;
    const w = this.planar();
    this.vx = -w * this.py; this.vy = w * this.px;
  }
  die(reason) {
    this.say(reason, 'bad');
    this.alive = false;
    this.deathReason = reason;
  }

  /** Back in business after a mishap: on the last solid ground, or in orbit. */
  respawn() {
    this.alive = true;
    this.heat = 0;
    this.input.thrust = false;
    const b = this.home;
    if (hasSolidSurface(b)) {
      this.land(b, this.theta - this.sys.planarAngle(b));
    } else {
      this.orbit(b, Math.max(b.radius * 0.15, atmosphereTop(b) * 1.5), this.theta);
      this.say(`Moved to a safe orbit around ${b.name}`);
    }
  }

  /** Switch home world when the astronaut crosses into another sphere of influence. */
  checkHome(hier) {
    if (this.grounded || this.held) return;
    const p = this.sys.primaryAt(this.x, this.y, hier);
    if (p && p !== this.home) this.rehome(p);
  }

  rehome(p) {
    const ox = this.home.x, oy = this.home.y, ovx = this.home.vx, ovy = this.home.vy;
    this.px += ox - p.x; this.py += oy - p.y;
    this.vx += ovx - p.vx; this.vy += ovy - p.vy;
    this.home = p;
    this.updateTides();
    this.say(`Entered ${p.name}'s sphere of influence`);
  }

  /** The home world was removed or swallowed. */
  rescue(into) {
    const lost = this.home;
    if (into) {
      const ang = this.theta;
      this.home = into;
      if (this.grounded && hasSolidSurface(into)) this.land(into, ang - this.sys.planarAngle(into));
      else this.orbit(into, into.radius * 0.3, ang);
    }
    this.say(`${lost.name} is gone`, 'warn');
  }

  /** Orbit summary around home: periapsis/apoapsis altitude, if bound. */
  orbitInfo() {
    const b = this.home;
    const r = this.r;
    const v2 = this.vx * this.vx + this.vy * this.vy;
    const eps = v2 / 2 - b.gm / r;
    const hMom = this.px * this.vy - this.py * this.vx;
    if (eps >= 0) return { bound: false, speed: Math.sqrt(v2) };
    const a = -b.gm / (2 * eps);
    const e = Math.sqrt(Math.max(0, 1 - (hMom * hMom) / (b.gm * a)));
    return {
      bound: true,
      speed: Math.sqrt(v2),
      periapsis: a * (1 - e) - b.radius,
      apoapsis: a * (1 + e) - b.radius,
      period: TAU * Math.sqrt((a * a * a) / b.gm),
    };
  }

  serialize() {
    return {
      home: this.home ? this.home.uid : null, homeId: this.home?.id,
      px: this.px, py: this.py, vx: this.vx, vy: this.vy,
      grounded: this.grounded, phiB: this.phiB, engine: this.engine, suit: this.suit,
    };
  }
}
