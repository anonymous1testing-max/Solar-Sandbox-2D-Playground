// Solar Sandbox: Space — planetary surfaces.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Each solid world gets one height field defined on its sphere. The globe
// texture you see from space and the ground you walk on are both sampled from
// it, so the coastline you saw from orbit is the coastline you land on.
//
//  * Large scale: 3D fractal noise on the unit sphere (continents, basins).
//  * Fine scale: periodic 1D noise along the equator, octave by octave down
//    to under a metre, with amplitude falling as wavelength^0.7 (a fractal
//    roughness similar to real terrain).
//  * Craters on airless worlds, at every size from hundreds of km down to a
//    few metres: a bowl below the surroundings with a raised rim.
//
// Heights are metres relative to the body's mean radius.

import { Noise3, periodicNoise1, hash01 } from './noise.js';
import { refArrays, refHeight, refColor } from './picture.js';
import { TAU, G, clamp } from '../core/units.js';

// Per-world look and roughness. relief: typical height range (m) at continent
// scale; craters: share of crater sites filled (0 = none).
const STYLES = {
  mercury: { relief: 2500, craters: 0.45, palette: 'mercury' },
  venus: { relief: 2200, craters: 0.02, palette: 'venus' },
  earth: { relief: 4200, craters: 0, palette: 'earth', sea: true },
  moon: { relief: 3000, craters: 0.5, palette: 'moon' },
  mars: { relief: 5000, craters: 0.25, palette: 'mars' },
  ceres: { relief: 2500, craters: 0.45, palette: 'ceres' },
  io: { relief: 1800, craters: 0, palette: 'io', volcanoes: true },
  europa: { relief: 250, craters: 0.03, palette: 'europa', cracks: true },
  ganymede: { relief: 1500, craters: 0.3, palette: 'ganymede' },
  callisto: { relief: 1800, craters: 0.55, palette: 'callisto' },
  titan: { relief: 600, craters: 0.02, palette: 'titan', lakes: true },
  triton: { relief: 600, craters: 0.08, palette: 'triton' },
  pluto: { relief: 2500, craters: 0.2, palette: 'pluto' },
  charon: { relief: 2500, craters: 0.35, palette: 'charon' },
  eris: { relief: 1200, craters: 0.25, palette: 'eris' },
};

const KIND_STYLE = {
  rocky: { relief: 3000, craters: 0.2, palette: 'custom' },
  icy: { relief: 1200, craters: 0.25, palette: 'custom' },
};

export function hasSolidSurface(body) {
  return body.kind === 'rocky' || body.kind === 'icy';
}

/** Rough colour of a glowing body at temperature T (K), 0–255. */
export function glowColor(T) {
  if (T < 1000) return [140, 20, 0];
  if (T < 2000) return mix([140, 20, 0], [255, 90, 20], (T - 1000) / 1000);
  if (T < 4000) return mix([255, 90, 20], [255, 180, 100], (T - 2000) / 2000);
  if (T < 7000) return mix([255, 180, 100], [255, 235, 215], (T - 4000) / 3000);
  return mix([255, 235, 215], [215, 225, 255], clamp((T - 7000) / 15000, 0, 1));
}

/** Tint of the cloud deck you are in (or null between decks). */
export function cloudTint(body, p) {
  if (body.kind === 'star') return null;
  const bar = p / 1e5;
  if (body.kind === 'iceGiant') {
    if (bar > 0.8 && bar < 2.5) return [175, 225, 235];
    if (bar > 4 && bar < 40) return [190, 200, 170];
    return null;
  }
  if (bar > 0.5 && bar < 1.2) return [235, 228, 210]; // ammonia ice
  if (bar > 1.6 && bar < 3.5) return [170, 115, 70]; // ammonium hydrosulfide
  if (bar > 4.5 && bar < 8) return [150, 165, 190]; // water
  return null;
}

/**
 * What you see inside a giant: sunlight dims through the cloud decks (it is
 * near black by ~10 bar), then the fluid itself starts to glow as it heats
 * past ~1000 K, red to orange to white-hot.
 */
/**
 * Inside a star: the colour of the plasma around you. Its own surface colour
 * at the top, a deep churning orange through the convection zone, brighter
 * and whiter through the radiative zone, white-hot in the core.
 */
export function starColor(body, f) {
  const base = glowColor(body.temp ? body.temp.day : 5772);
  const c = ramp([
    [0.0, [255, 252, 244]],
    [0.25, mix(base, [255, 246, 228], 0.8)],
    [0.55, mix(base, [255, 225, 175], 0.55)],
    [0.713, mix(base, [255, 150, 60], 0.4)],
    [0.95, mix(base, [255, 120, 40], 0.5)],
    [0.999, mix(base, [255, 150, 60], 0.25)],
    [1.0, base],
  ], f);
  return c.map((v) => Math.round(v));
}

function interiorColor(body, alt, sunUp) {
  if (body.kind === 'star') return starColor(body, 1 + alt / body.radius);
  const { p, T } = interiorAt(body, body.radius + alt);
  const top = skyColor(body, 0, sunUp);
  const light = Math.exp(-Math.max(0, p / 1e5 - 1) / 2.5);
  const tint = cloudTint(body, p);
  let c = mix([4, 3, 3], tint ? mix(top, tint, 0.5) : top, light);
  const glow = clamp((T - 900) / 3000, 0, 1);
  if (glow > 0) c = mix(c, glowColor(T), glow * 0.85);
  return c.map((v) => Math.round(v));
}

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a, b, t) {
  t = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function ramp(stops, t) {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      return mix(c0, c1, (t - t0) / (t1 - t0));
    }
  }
  return stops[stops.length - 1][1];
}

const C = (hex) => hexToRgb(hex);

// Colour ramps by normalised height (−1 … 1).
const PALETTES = {
  mercury: [[-1, C('#5d5853')], [0, C('#8f8982')], [1, C('#b7b0a6')]],
  venus: [[-1, C('#6e4b2a')], [0, C('#9a6e3d')], [1, C('#c49a5e')]],
  moon: [[-1, C('#4e4d4a')], [-0.2, C('#6d6b67')], [0.15, C('#9d9a94')], [1, C('#c4c0b9')]],
  mars: [[-1, C('#6b2f17')], [-0.2, C('#9c4422')], [0.4, C('#c1693a')], [1, C('#d9a27a')]],
  ceres: [[-1, C('#4a4946')], [0, C('#686661')], [1, C('#8a8781')]],
  io: [[-1, C('#7a4a17')], [-0.2, C('#d6a13a')], [0.3, C('#e9d36a')], [1, C('#f3eeb5')]],
  europa: [[-1, C('#9b7a55')], [0, C('#d8ccb4')], [1, C('#f0ebe0')]],
  ganymede: [[-1, C('#5b5249')], [0, C('#8c8379')], [1, C('#c9c0b4')]],
  callisto: [[-1, C('#3c352d')], [0, C('#5f564b')], [1, C('#8e8476')]],
  titan: [[-1, C('#3b3328')], [-0.3, C('#7a5f33')], [0.3, C('#a8823e')], [1, C('#c9a564')]],
  triton: [[-1, C('#9d8378')], [0, C('#cdb7ab')], [1, C('#efe4dc')]],
  pluto: [[-1, C('#5b3420')], [-0.2, C('#8e5a3a')], [0.2, C('#d7c2a6')], [1, C('#f3ebdf')]],
  charon: [[-1, C('#5d5751')], [0, C('#8d8780')], [1, C('#b9b3ab')]],
  eris: [[-1, C('#bdb9b4')], [0, C('#dedbd7')], [1, C('#f7f6f4')]],
};

const EARTH = {
  deep: C('#0b2e6b'), shallow: C('#1f63ad'), coast: C('#3a8fc9'),
  sand: C('#d7c58e'), grass: C('#4c8a36'), forest: C('#2f6a2a'), dry: C('#a8965e'),
  rock: C('#7b6b58'), snow: C('#f3f5f8'),
};

export class Surface {
  constructor(body) {
    this.body = body;
    this.R = body.radius;
    this.seed = body.seed >>> 0;
    this.noise = new Noise3(this.seed);
    this.solid = hasSolidSurface(body);
    let style = STYLES[(body.look || body.id)] || KIND_STYLE[body.kind] || KIND_STYLE.rocky;
    // The world editor's "Mountains" and "Craters" dials scale the look.
    const craterK = body.craters ?? 1;
    if (craterK !== 1) style = { ...style, craters: clamp(style.craters * craterK + (craterK > 1 && style.craters < 0.05 ? (craterK - 1) * 0.1 : 0), 0, 0.9) };
    this.style = style;
    // Relief shrinks for small custom worlds so a 50 km moon is not all cliff.
    this.relief = style.relief * (STYLES[(body.look || body.id)] ? 1 : clamp(this.R / 3e6, 0.05, 2)) * clamp(body.relief ?? 1, 0.02, 4);
    this.sea = !!style.sea || (!!body.ocean && body.kind === 'rocky');
    this.base = body.color ? hexToRgb(body.color) : [128, 128, 128];
    this.circ = TAU * this.R;
    // "Generate from picture": the continents and seas of an uploaded map.
    this.ref = this.solid ? refArrays(body.landRef) : null;
    // Its colours come from the picture, over Earth's sea-and-land palette
    // (or the world's own colour if it has no seas), not the copied look's.
    if (this.ref) this.style = { ...this.style, palette: 'custom' };
  }

  /** Continent-scale height (m) at a point on the unit sphere. */
  large(x, y, z) {
    const n = this.noise;
    const s = this.style;
    let h;
    if (this.ref) {
      // Follow the picture's land and seas; generated hills, ridges and
      // fractal coasts are added on top, finer than the picture can show.
      const r = refHeight(this.ref, x, y, z);
      const fine = n.fbm(x * 6 + 3, y * 6, z * 6, 5);
      const c = r + fine * 0.07;
      if (this.sea && c < 0) h = c * 0.9 - 0.04;
      else {
        const up = this.sea ? clamp(c * 6, 0, 1) : 1;
        const mtn = n.ridged(x * 4.4, y * 4.4 + 5, z * 4.4, 5) * up;
        h = (this.sea ? 0.01 : 0) + c * 0.85 + mtn * (0.15 + 0.45 * Math.max(0, c)) + fine * 0.2;
      }
      return h * this.relief;
    }
    if (this.sea) {
      const c = n.fbm(x * 1.1 + 3, y * 1.1, z * 1.1, 6) - 0.1;
      const land = clamp(c * 6, -1, 1);
      const mtn = n.ridged(x * 2.2, y * 2.2 + 5, z * 2.2, 5) * clamp(c * 10, 0, 1);
      h = land * 0.45 + mtn * 0.75 - 0.05;
    } else {
      h = n.fbm(x * 1.6 + 7, y * 1.6, z * 1.6, 7) * 1.6;
      if (s.volcanoes) h += Math.max(0, n.noise(x * 6, y * 6, z * 6) - 0.35) * 2.5;
      if (s.cracks) h -= Math.max(0, 1 - Math.abs(n.noise(x * 9, y * 9, z * 9)) * 12) * 0.8;
    }
    return h * this.relief;
  }

  /**
   * Ground height (m) at body-fixed angle phi around the orbital-plane
   * equator. minLambda skips detail finer than that many metres (for drawing
   * from far away); physics uses the full detail.
   */
  heightAt(phi, minLambda = 0.6) {
    const h0 = this.large(Math.cos(phi), Math.sin(phi), 0);
    let h = h0;
    if (!this.solid) return 0;
    const u = (((phi / TAU) % 1) + 1) % 1; // 0…1 around the world
    // Fine fractal roughness: plains and hilly country alternate.
    const rough = 0.35 + 0.65 * clamp(this.noise.noise(Math.cos(phi) * 4 + 11, Math.sin(phi) * 4, 2.5) + 0.5, 0, 1);
    const lambda0 = this.circ / 10;
    let lambda = this.circ / 640;
    let k = 0;
    while (lambda >= minLambda && k < 30) {
      const period = Math.max(1, Math.round(this.circ / lambda));
      const amp = this.relief * rough * (lambda / lambda0) ** 0.7;
      h += amp * 2 * periodicNoise1(u * period, period, this.seed + k * 7919);
      lambda *= 0.5;
      k++;
    }
    // A world generated from a picture keeps the picture's coastline: fine
    // detail roughens the ground but does not drown land or raise islands.
    if (this.ref && this.sea) h = h0 > 0 ? Math.max(h, 2 + h0 * 0.25) : Math.min(h, -2 + h0 * 0.25);
    if (this.style.craters > 0) h += this.craters(u, Math.max(3, minLambda * 2));
    // Craters dug by impacts (thrown models), kept on the body itself.
    const dn = this.body.dents;
    if (dn && dn.length) h += this.dentsAt(u * this.circ, dn);
    return h;
  }

  /** Height change from impact craters at arc position s: a bowl with a raised rim. */
  dentsAt(s, list) {
    let h = 0;
    const C = this.circ;
    for (const d of list) {
      let dist = Math.abs(s - d.s) % C;
      if (dist > C / 2) dist = C - dist;
      const x = dist / d.r;
      if (x > 2.2) continue;
      const rim = d.d * 0.25;
      h += x < 1 ? (x * x - 1) * d.d + rim : rim * Math.exp(-(((x - 1) / 0.35) ** 2));
    }
    return h;
  }

  /** Craters crossing the point u (0…1 around the world), all sizes. */
  craters(u, minD = 3) {
    const s = u * this.circ;
    const density = this.style.craters;
    let D = Math.min(250e3, this.circ / 25);
    let h = 0;
    let level = 0;
    while (D >= minD && level < 30) {
      const cell = D * 3;
      const count = Math.max(1, Math.floor(this.circ / cell));
      const cellLen = this.circ / count;
      const ci = Math.floor(s / cellLen);
      for (let dc = -1; dc <= 1; dc++) {
        const c = (((ci + dc) % count) + count) % count;
        if (hash01(c, level, this.seed) >= density) continue;
        const d = D * (0.5 + 0.5 * hash01(c, level, this.seed + 1));
        const centre = (c + 0.15 + 0.7 * hash01(c, level, this.seed + 2)) * cellLen;
        let dist = Math.abs(s - centre);
        if (dist > this.circ / 2) dist = this.circ - dist;
        const x = dist / (d / 2);
        if (x > 2) continue;
        const depth = d * (d < 15e3 ? 0.18 : d < 80e3 ? 0.08 : 0.04);
        const rim = depth * 0.3;
        h += x < 1 ? (x * x - 1) * depth + rim : rim * Math.exp(-(((x - 1) / 0.3) ** 2));
      }
      D *= 0.5;
      level++;
    }
    return h;
  }

  /** Local slope angle (rad) of the ground at phi. */
  slopeAt(phi, dphi = 0.5 / this.R) {
    const dh = this.heightAt(phi + dphi) - this.heightAt(phi - dphi);
    return Math.atan2(dh, 2 * dphi * this.R);
  }

  /** The picture's colour at a point on the unit sphere, if it was generated from one. */
  refColorAt(x, y, z) {
    return this.ref ? refColor(this.ref, x, y, z) : null;
  }

  /** Is the ground at height h underwater? */
  isWater(h) {
    return this.sea && h < 0;
  }

  /**
   * Colour (0–255 RGB) of the surface for height h (m) at latitude lat (rad).
   * Shared by the globe texture and the ground you walk on.
   */
  color(h, lat = 0, detail = 0) {
    const t = clamp(h / (this.relief * 1.2), -1, 1);
    const alat = Math.abs(lat);
    if ((this.body.look || this.body.id) === 'earth' || (this.sea && this.style.palette === 'custom')) {
      if (h < 0) {
        const d = clamp(-h / 3000, 0, 1);
        const c = d < 0.05 ? mix(EARTH.coast, EARTH.shallow, d / 0.05) : mix(EARTH.shallow, EARTH.deep, (d - 0.05) / 0.6);
        const ice = 1.22 + (detail - 0.5) * 0.16;
        return alat > ice ? mix(c, EARTH.snow, clamp((alat - ice) / 0.04, 0, 0.9)) : c;
      }
      let c;
      const dry = clamp(Math.abs(alat - 0.4) < 0.18 ? 1 - Math.abs(alat - 0.4) / 0.18 : 0, 0, 1) * (0.6 + 0.4 * detail);
      if (h < 25) c = EARTH.sand;
      else if (h < 1200) c = mix(mix(EARTH.grass, EARTH.forest, 0.5 + detail * 0.5), EARTH.dry, dry);
      else if (h < 2800) c = mix(EARTH.grass, EARTH.rock, (h - 1200) / 1600);
      else c = mix(EARTH.rock, EARTH.snow, (h - 2800) / 600);
      const snowLat = 1.12 + (detail - 0.5) * 0.16;
      if (alat > snowLat) c = mix(c, EARTH.snow, (alat - snowLat) / 0.1);
      return c;
    }
    const pal = PALETTES[this.style.palette];
    let c;
    if (pal) c = ramp(pal, t + detail * 0.15);
    else {
      const b = this.base;
      c = mix(mix(b, [0, 0, 0], 0.45), mix(b, [255, 255, 255], 0.35), (t + 1) / 2 + detail * 0.1);
    }
    if ((this.body.look || this.body.id) === 'mars' && alat > 1.25) c = mix(c, [240, 240, 235], (alat - 1.25) / 0.1);
    if ((this.body.look || this.body.id) === 'titan' && h < -this.relief * 0.35) c = mix(c, [25, 24, 22], 0.85);
    return c;
  }
}

// ---------------------------------------------------------------------------
// Atmospheres: exponential, ρ(h) = ρ₀·e^(−h/H). Below the 1-bar level of a gas
// giant the same law keeps going, so the air thickens without limit as you
// sink, which is what crushes probes there.

/** A world you can sink into: gas and ice giants (and custom ones). */
export function isFluidWorld(body) {
  return !!body.atmo && !hasSolidSurface(body);
}

// A star's inside: Eddington's standard model, the n = 3 polytrope
// (θ'' + 2θ'/ξ + θ³ = 0), solved once. ρ = ρc θ³, P = Pc θ⁴ with
// ρc = 54.18 ρ̄ and Pc = π G α² ρc² (α = R/ξ₁); the mass inside ξ is
// M (−ξ²θ')/2.018; the temperature is the ideal gas's, μ = 0.62 (ionised
// hydrogen and helium). The Sun: ~12 million K, 76 g/cm³ and 1.2×10¹⁶ Pa at
// the centre (the real Sun is denser in its core: 15.7 MK, 150 g/cm³).
const LE = (() => {
  const h = 0.002, xi = [0], th = [1], mm = [0];
  let x = 1e-6, y = 1, z = -x / 3; // θ, θ'
  const f = (x, y, z) => [z, -(Math.max(y, 0) ** 3) - (2 * z) / x];
  while (y > 0 && x < 10) {
    const [a1, b1] = f(x, y, z);
    const [a2, b2] = f(x + h / 2, y + (h / 2) * a1, z + (h / 2) * b1);
    const [a3, b3] = f(x + h / 2, y + (h / 2) * a2, z + (h / 2) * b2);
    const [a4, b4] = f(x + h, y + h * a3, z + h * b3);
    y += (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
    z += (h / 6) * (b1 + 2 * b2 + 2 * b3 + b4);
    x += h;
    xi.push(x); th.push(Math.max(y, 0)); mm.push(-x * x * z);
  }
  return { h, xi1: x, th, mm, mT: mm[mm.length - 1] };
})();
const MU_STAR = 0.62, M_H = 1.6726e-27, K_B = 1.380649e-23;

function starInterior(body, r) {
  const a = body.atmo, R = body.radius;
  const Teff = body.temp ? body.temp.day : 5772;
  const d = R - r;
  // Near the top: the photosphere on an adiabat, as in a giant.
  const s = 1 + d / (3.5 * a.H);
  const pTop = a.p0 * s ** 3.5, Ttop = Teff * s;
  const rhoTop = (MU_STAR * M_H * pTop) / (K_B * Ttop);
  const xi = Math.min(LE.xi1, (LE.xi1 * Math.max(r, 0)) / R);
  const u = xi / LE.h, i = Math.min(LE.th.length - 2, u | 0), fr = u - i;
  const th = LE.th[i] + (LE.th[i + 1] - LE.th[i]) * fr;
  const m = (LE.mm[i] + (LE.mm[i + 1] - LE.mm[i]) * fr) / LE.mT;
  const G = 6.674e-11;
  const rhoMean = (3 * body.gm) / (4 * Math.PI * G * R ** 3);
  const rhoC = 54.18 * rhoMean, al = R / LE.xi1;
  const pC = Math.PI * G * al * al * rhoC * rhoC;
  const pPoly = pC * th ** 4, rhoPoly = rhoC * th ** 3;
  const deep = pPoly > pTop;
  const p = deep ? pPoly : pTop, rho = deep ? rhoPoly : rhoTop;
  const T = deep ? Math.max(Teff, (MU_STAR * M_H * p) / (K_B * Math.max(rho, 1e-12))) : Ttop;
  return { rho, p, T, g: (body.gm * m) / Math.max(r * r, 1), f: r / R };
}

/** Temperature at the 1 bar level (cloud tops) of a fluid world. */
function topTemp(body) {
  const t = body.temp;
  return t ? Math.max(20, (t.day + t.night) / 2) : 150;
}

/**
 * The inside of a gas or ice giant at distance r from its centre.
 *
 * Near the top: an ideal-gas atmosphere on a dry adiabat. For H₂/He the
 * lapse rate is g/cp with cp = 3.5 R/μ, and since H = R T₀/(μ g) that is
 * T₀/(3.5 H): T = T₀ s, p = p₀ s^3.5, ρ = ρ₀ s^2.5 with s = 1 + depth/(3.5 H).
 * (Jupiter: 1.7 K/km, ~2000 K and a few kbar 1000 km down.)
 * Deeper: an n = 1 polytrope, the classic model of a giant planet's
 * interior: ρ = ρc sin x / x, P = K ρ², with x = π r/R, ρc = π² ρ̄/3 and
 * K = 2 G R²/π. (Jupiter: ~40 Mbar and ~4 g/cm³ at the centre.)
 * Below 1% depth whichever is thinner wins, which joins the two smoothly. Temperature
 * follows the same adiabat all the way down: T = T₀ (P/p₀)^(2/7)
 * (Jupiter: ~24 000 K at the centre).
 */
export function interiorAt(body, r) {
  if (body.kind === 'star' && r < body.radius) return starInterior(body, r);
  const a = body.atmo;
  const R = body.radius;
  const T0 = topTemp(body);
  if (r >= R) {
    const alt = r - R;
    const p = a.p0 * Math.exp(-alt / a.H);
    return { rho: a.rho0 * Math.exp(-alt / a.H), p, T: T0, g: body.gm / (r * r) };
  }
  const d = R - r;
  const s = 1 + d / (3.5 * a.H);
  const pIdeal = a.p0 * s ** 3.5, rhoIdeal = a.rho0 * s ** 2.5;
  const x = Math.max(1e-6, (Math.PI * r) / R);
  const rhoMean = (3 * body.gm) / (4 * Math.PI * G * R ** 3);
  const rhoC = ((Math.PI * Math.PI) / 3) * rhoMean;
  const rhoPoly = rhoC * (x < 1e-3 ? 1 : Math.sin(x) / x);
  const K = (2 * G * R * R) / Math.PI;
  const pPoly = K * rhoPoly * rhoPoly;
  // (The polytrope thins to nothing at the very top, so it only takes over below 1% depth.)
  const deep = d > 0.01 * R;
  const p = deep ? Math.min(pIdeal, pPoly) : pIdeal;
  const rho = deep ? Math.min(rhoIdeal, rhoPoly) : rhoIdeal;
  const T = T0 * (p / a.p0) ** (2 / 7);
  // Gravity from the mass inside r (the same polytrope).
  const m = x < 1e-3 ? (x ** 3) / (3 * Math.PI) : (Math.sin(x) - x * Math.cos(x)) / Math.PI;
  const g = (body.gm * m) / Math.max(r * r, 1);
  return { rho, p, T, g };
}

/** What you are passing through inside a fluid world, from pressure and temperature. */
export function interiorLayer(body, p, T, f = 1) {
  const bar = p / 1e5;
  if (body.kind === 'star') {
    // The Sun's zones, by fraction of the radius.
    if (f > 0.9985) return 'Photosphere: the glowing surface';
    if (f > 0.713) return 'Convection zone: boiling plasma';
    if (f > 0.25) return 'Radiative zone: light takes 100 000 years to cross it';
    return 'Core: hydrogen fusing into helium';
  }
  const ice = body.kind === 'iceGiant';
  if (bar < 0.5) return 'Upper haze';
  if (ice) {
    if (bar < 2.5) return 'Methane ice clouds';
    if (bar < 40) return 'Hydrogen sulfide & ammonia clouds';
    if (bar < 2e3) return 'Deep hydrogen–helium envelope';
    if (bar < 1e5) return 'Hot water–ammonia ocean';
    if (bar < 5e6) return 'Superionic water mantle';
    return 'Rock & iron core';
  }
  if (bar < 1.2) return 'Ammonia ice clouds';
  if (bar < 3.5) return 'Ammonium hydrosulfide clouds';
  if (bar < 8) return 'Water clouds';
  if (bar < 1e3 || T < 1500) return 'Deep hydrogen–helium atmosphere';
  if (bar < 1e6) return 'Supercritical hydrogen (no surface, no sea)';
  if (bar < 2e6) return 'Liquid metallic hydrogen · helium rain';
  if (bar < 3e7) return 'Liquid metallic hydrogen';
  return 'Dense core';
}

/**
 * Earth: the US Standard Atmosphere 1976 (altitude km, density kg/m³,
 * pressure Pa), interpolated log-linearly. A single exponential is ~3× too
 * dense at 40 km and far off above 80 km, which matters for reentry.
 */
const US1976 = [
  [0, 1.225, 101325], [5, 0.7364, 54048], [11, 0.3639, 22632], [20, 0.08803, 5474.9],
  [32, 0.01322, 868.02], [47, 1.427e-3, 110.91], [51, 8.594e-4, 66.939], [71, 6.421e-5, 3.9564],
  [86, 6.958e-6, 0.3734], [100, 5.604e-7, 0.032], [120, 2.222e-8, 2.54e-3], [150, 2.076e-9, 4.5e-4],
  [200, 2.541e-10, 8.47e-5], [300, 1.916e-11, 8.77e-6],
];
const TABLES = { earth: US1976 };

function fromTable(t, altKm, col) {
  if (altKm <= t[0][0]) {
    // Below sea level: continue the lowest layer.
    const [z0, a0] = [t[0][0], t[0][col]], [z1, a1] = [t[1][0], t[1][col]];
    return a0 * Math.exp((Math.log(a1 / a0) / (z1 - z0)) * (altKm - z0));
  }
  for (let i = 1; i < t.length; i++) {
    if (altKm <= t[i][0]) {
      const z0 = t[i - 1][0], z1 = t[i][0], a0 = t[i - 1][col], a1 = t[i][col];
      return a0 * Math.exp((Math.log(a1 / a0) * (altKm - z0)) / (z1 - z0));
    }
  }
  const n = t.length - 1;
  const z0 = t[n - 1][0], z1 = t[n][0], a0 = t[n - 1][col], a1 = t[n][col];
  return a1 * Math.exp((Math.log(a1 / a0) * (altKm - z1)) / (z1 - z0));
}

export function airDensity(body, alt) {
  const a = body.atmo;
  if (!a) return 0;
  if (alt < 0 && isFluidWorld(body)) return interiorAt(body, body.radius + alt).rho;
  const t = TABLES[body.id];
  if (t && a.rho0 === 1.225) return fromTable(t, alt / 1000, 1);
  return a.rho0 * Math.exp(-alt / a.H);
}

export function airPressure(body, alt) {
  const a = body.atmo;
  if (!a) return 0;
  if (alt < 0 && isFluidWorld(body)) return interiorAt(body, body.radius + alt).p;
  const t = TABLES[body.id];
  if (t && a.rho0 === 1.225) return fromTable(t, alt / 1000, 2);
  return a.p0 * Math.exp(-alt / a.H);
}

/** Main gas of the air: sets heat capacity ratio and Sutton–Graves constant. */
function gasOf(body) {
  if (body.kind === 'gas' || body.kind === 'iceGiant') return 'h2';
  if ((body.look || body.id) === 'venus' || (body.look || body.id) === 'mars') return 'co2';
  return 'n2';
}
// γ = cp/cv; Sutton–Graves k (kg^½/m) for stagnation heating q = k √(ρ/Rn) v³.
const GAS = { n2: { gamma: 1.4, kSG: 1.7415e-4, cp: 1005 }, co2: { gamma: 1.29, kSG: 1.8960e-4, cp: 840 }, h2: { gamma: 1.42, kSG: 0.6556e-4, cp: 12000 } };
export function gasProps(body) { return GAS[gasOf(body)]; }

/** Speed of sound, m/s: √(γ p / ρ). */
export function soundSpeed(body, alt) {
  const rho = airDensity(body, alt);
  if (!(rho > 0)) return 0;
  return Math.sqrt((gasProps(body).gamma * airPressure(body, alt)) / rho);
}

/** Air temperature, K, from the ideal gas law (p = ρ R T / M, with the world's own p/ρ). */
export function airTemp(body, alt) {
  if (alt < 0 && isFluidWorld(body)) return interiorAt(body, body.radius + alt).T;
  const t = body.temp ? (body.temp.day + body.temp.night) / 2 : 250;
  const a = body.atmo;
  if (!a) return t;
  // Scale the surface temperature by the change in p/ρ (= R T / M) with height.
  const r0 = a.p0 / a.rho0, rz = airPressure(body, alt) / Math.max(airDensity(body, alt), 1e-30);
  return clamp(t * (rz / r0), 3, 5000);
}

/** Height above which the air is negligible (density below 1e-9 of surface). */
export function atmosphereTop(body) {
  return body.atmo ? body.atmo.H * 20 : 0;
}

/** Sky colour on the day side at altitude alt, as RGB 0–255. */
export function skyColor(body, alt, sunUp) {
  const a = body.atmo;
  const space = [3, 4, 10];
  if (!a) return space;
  if (alt < 0 && isFluidWorld(body)) return interiorColor(body, alt, sunUp);
  if (body.kind === 'star') {
    // Above a star: the glowing chromosphere and corona, fading into space
    // over a few percent of its radius.
    const g = glowColor(body.temp ? body.temp.day : 5772);
    const k = 0.4 + 0.5 * Math.exp(-alt / (a.H * 4));
    return mix(space, g, k * Math.exp(-alt / (body.radius * 0.03)) + 0.04).map((v) => Math.round(v));
  }
  // Sky brightness follows the column of air above you (p / p₀): deep blue
  // at airliner height, dark navy at 20 km, black by ~35 km on Earth. Very
  // thin atmospheres (Pluto, Triton) never get a bright sky at all.
  const col = airPressure(body, Math.max(0, alt)) / a.p0;
  const thick = clamp(Math.log10(Math.max(a.p0, 1)) / 4, 0, 1) * clamp(1 + Math.log10(Math.max(col, 1e-12)) / 2.1, 0, 1) ** 1.2;
  const tint = {
    earth: [110, 170, 235], venus: [214, 160, 82], mars: [214, 170, 130], titan: [200, 140, 60],
    jupiter: [190, 160, 120], saturn: [210, 190, 140], uranus: [150, 215, 225], neptune: [80, 120, 220],
    sun: [255, 210, 120],
  }[(body.look || body.id)] || hexToRgb(body.color || '#88aaff');
  const day = mix(space, tint, thick);
  const dusk = mix(space, mix(tint, [235, 120, 60], 0.6), thick * 0.7);
  if (sunUp > 0.1) return day;
  if (sunUp > -0.15) return mix(dusk, day, (sunUp + 0.15) / 0.25);
  return mix(space, dusk, clamp((sunUp + 0.35) / 0.2, 0, 1) * 0.6);
}
