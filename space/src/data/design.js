// Solar Sandbox: Space — turning build-tray choices into real bodies.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// A "design" is what the creation panel edits: kind, mass, radius, look,
// air, oceans, clouds, rings, spin. specFromDesign() turns it into a body
// spec in SI units, with air density, scale height and temperatures worked
// out from the physics (gravity, distance to the nearest star).

import { TEMPLATES, SOLAR_SYSTEM } from './bodies.js';
import { G, EARTH_MASS, SUN_MASS, clamp } from '../core/units.js';

const KM = 1000;
export const JUPITER_MASS = 1.89813e27;

/** Display unit for a body's mass: always Earths, the easiest to picture. */
export function massUnit() {
  return { k: EARTH_MASS, one: 'Earth', many: 'Earths' };
}

/** Slider ranges (kg, m) for each kind: wide, but physically sensible. */
export function massRange(kind) {
  if (kind === 'star') return [0.08 * SUN_MASS, 60 * SUN_MASS];
  if (kind === 'gas' || kind === 'iceGiant') return [5 * EARTH_MASS, 13 * JUPITER_MASS];
  return [1e-7 * EARTH_MASS, 20 * EARTH_MASS];
}

export function radiusRange(kind) {
  if (kind === 'star') return [3000 * KM, 2e7 * KM];
  if (kind === 'gas' || kind === 'iceGiant') return [15000 * KM, 2.2e5 * KM];
  return [20 * KM, 25000 * KM];
}

/** Rough colour of a star of temperature T (K), for its light and glow. */
export function starColorOf(T) {
  const stops = [[2500, [255, 120, 60]], [3500, [255, 160, 90]], [5000, [255, 210, 140]], [5800, [255, 220, 120]],
    [7500, [250, 245, 235]], [10000, [215, 228, 255]], [20000, [165, 190, 255]], [40000, [140, 170, 255]]];
  let c = stops[0][1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i], [t1, c1] = stops[i + 1];
    if (T >= t0 && T <= t1) { const k = (T - t0) / (t1 - t0); c = c0.map((v, j) => v + (c1[j] - v) * k); break; }
    if (T > t1) c = c1;
  }
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

export function designFromTemplate(t) {
  return {
    source: 'template', template: t.id, name: t.label, kind: t.kind, group: t.group,
    mass: t.mS ? t.mS * SUN_MASS : t.mE * EARTH_MASS, radius: t.radiusKm * KM,
    color: t.color, atmo: t.atmo ?? 0, ocean: !!t.ocean, cloudCover: t.cloudCover || 0, clouds: t.clouds || null,
    rings: t.rings ? { ...t.rings } : null, rotH: t.rotH || 24, tilt: t.tilt || 0, tempK: t.tempK || 0,
    flatten: t.flatten || 0, look: t.look || null, relief: 1, craters: 1, atmoColor: null, texture: null,
  };
}

export function designFromReal(d) {
  return {
    source: 'copy', copyOf: d.id, name: `${d.name} II`, kind: d.kind, group: d.kind === 'star' ? 'star' : 'planet',
    mass: d.gm / G, radius: d.radius, color: d.color, atmo: d.atmo ? d.atmo.p0 / 101325 : 0, atmoSpec: d.atmo || null, atmoG: d.gm / (d.radius * d.radius),
    ocean: !!d.ocean, cloudCover: 0, clouds: d.clouds || null, rings: d.rings ? { ...d.rings } : null,
    rotH: d.rotH, tilt: d.tilt || 0, tempK: d.kind === 'star' ? d.temp.day : 0, temp: d.temp,
    flatten: d.id === 'saturn' ? 0.098 : d.id === 'jupiter' ? 0.065 : 0, look: d.id, relief: 1, craters: 1, atmoColor: null, texture: null,
  };
}

/** Everything a live body can be edited back into. */
export function designFromBody(b) {
  return {
    source: 'body', name: b.name, kind: b.kind, mass: b.gm / G, radius: b.radius, color: b.color,
    atmo: b.atmo ? b.atmo.p0 / 101325 : 0,
    // Worlds made from scratch rebuild their air from gravity; real worlds and their copies keep theirs.
    atmoSpec: b.custom && !/-copy-/.test(b.id) ? null : b.atmo, atmoG: b.gm / (b.radius * b.radius), ocean: !!b.ocean, cloudCover: b.cloudCover || 0, seaState: b.seaState ?? 1,
    clouds: b.clouds, rings: b.rings ? { ...b.rings } : null, rotH: b.rotH, tilt: (b.tilt * 180) / Math.PI,
    tempK: b.kind === 'star' ? b.temp.day : 0, temp: b.temp, flatten: b.flatten || 0, look: b.look || (b.custom ? null : b.id),
    relief: b.relief ?? 1, craters: b.craters ?? 1, atmoColor: b.atmoColor, texture: b.texture, landRef: b.landRef || null,
  };
}

export function templateById(id) { return TEMPLATES.find((t) => t.id === id) || null; }
export function realById(id) { return SOLAR_SYSTEM.find((d) => d.id === id) || null; }

/**
 * Day and night temperatures (K) of a world `dist` metres from `star`.
 * Radiative balance with a Bond albedo of 0.3, a greenhouse boost that
 * grows with surface pressure, and a day–night swing that thick air evens
 * out (airless worlds bake by day and freeze by night).
 */
export function climate(design, star, dist) {
  if (!star || !(dist > 0)) return null;
  const Ts = star.temp?.day || 5772;
  const teq = Ts * Math.sqrt(star.radius / (2 * dist)) * 0.7 ** 0.25;
  const p = design.kind === 'gas' || design.kind === 'iceGiant' ? 1 : Math.max(0, design.atmo || 0);
  const tau = 0.75 * p ** 0.8;
  const mean = teq * (1 + 0.75 * tau) ** 0.25;
  const swing = (mean * 0.75) / (1 + 6 * p);
  return { day: Math.round(mean + swing * 0.6), night: Math.round(Math.max(20, mean - swing)) };
}

let made = 0;

/** A body spec (SI) for makeBody. env: { star, dist } for the climate. */
export function specFromDesign(d, env = {}) {
  const n = made++;
  const R = d.radius;
  const gm = G * d.mass;
  const g = gm / (R * R);
  const giant = d.kind === 'gas' || d.kind === 'iceGiant';
  // A kept air's scale height H = RT/(Mg) follows the world's gravity now:
  // making a world heavier squeezes its air down, lighter puffs it up.
  const kept = (spec) => {
    const g0 = d.atmoG || g;
    return Math.abs(g0 / g - 1) < 1e-6 ? spec : { ...spec, H: spec.H * (g0 / g) };
  };
  let atmo = null;
  if (d.kind === 'star') atmo = { rho0: 2e-4, H: clamp((8.314 * (d.tempK || 5772)) / (0.0006 * g), 5e4, 5e6), p0: 1e4 };
  else if (giant) atmo = d.atmoSpec ? kept(d.atmoSpec) : { rho0: 0.16, H: clamp((8.314 * 150) / (0.0023 * g), 5e3, 5e5), p0: 1e5 };
  else if (d.atmo > 0) {
    // Keep a copied world's real air if its pressure was not changed.
    if (d.atmoSpec && Math.abs(d.atmoSpec.p0 / 101325 - d.atmo) < 1e-9) atmo = kept(d.atmoSpec);
    else {
      const H = clamp((8.314 * 250) / (0.029 * g), 2e3, 2e5); // H = RT / (M g)
      atmo = { rho0: 1.225 * d.atmo, H, p0: 101325 * d.atmo };
    }
  }
  let temp;
  if (d.kind === 'star') temp = { day: d.tempK || 5772, night: d.tempK || 5772 };
  else temp = climate(d, env.star, env.dist) || d.temp || { day: 290, night: d.atmo >= 1 ? 270 : 150 };
  const base = d.source === 'copy' ? realById(d.copyOf) : null;
  return {
    id: `${d.source === 'copy' ? `${d.copyOf}-copy` : 'custom'}-${Date.now().toString(36)}-${n}`,
    name: d.name || 'New world', kind: d.kind, group: 'custom',
    gm, radius: R, rotH: d.rotH || 24, tilt: d.tilt || 0, atmo, temp, color: d.color,
    ocean: d.kind === 'rocky' && !!d.ocean, clouds: d.clouds || null, cloudCover: d.cloudCover || 0, seaState: d.seaState ?? 1,
    rings: d.rings ? { ...d.rings } : null, flatten: d.flatten || 0, look: d.look || null,
    relief: d.relief ?? 1, craters: d.craters ?? 1, atmoColor: d.atmoColor || null, texture: d.texture || null, landRef: d.landRef || null,
    seed: base ? (base.id.length * 7919 + n * 104729) >>> 0 : ((Date.now() & 0xffffff) + n * 7919) >>> 0,
    blurb: base ? `A copy of ${base.name}, made by you.` : 'Made by you.',
  };
}
