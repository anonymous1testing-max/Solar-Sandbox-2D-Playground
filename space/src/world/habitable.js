// Solar Sandbox: Space — a star's habitable zone and a world's temperature.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// The habitable zone uses Kopparapu et al. (2013, 2014): the conservative
// inner edge is the runaway greenhouse limit and the outer edge the maximum
// greenhouse limit, as effective stellar flux S_eff (Earth = 1) that shifts
// with the star's temperature. Distance d = sqrt(L / S_eff) AU. For the Sun
// that is about 0.95 to 1.68 AU.
//
// A world's temperature: the equilibrium temperature from the light of every
// star (albedo 0.3), warmed by a grey greenhouse that grows with its air, the
// same rule the game uses when a world is moved (data/design.js climate()).

import { clamp } from '../core/units.js';

const AU = 1.495978707e11;
const R_SUN = 6.957e8;
const T_SUN = 5772;

const INNER = [1.107, 1.332e-4, 1.58e-8, -8.308e-12, -1.931e-15];
const OUTER = [0.356, 6.171e-5, 1.698e-9, -3.198e-12, -5.575e-16];

function seff(c, T) {
  const t = clamp(T, 2600, 7200) - 5780;
  return c[0] + c[1] * t + c[2] * t * t + c[3] * t ** 3 + c[4] * t ** 4;
}

/** A star's luminosity in Suns, from its radius and surface temperature. */
export function luminosity(star) {
  const T = star.temp?.day || T_SUN;
  return (star.radius / R_SUN) ** 2 * (T / T_SUN) ** 4;
}

/** The star's habitable zone: { inner, outer } distances in metres. */
export function habitableZone(star) {
  const L = luminosity(star);
  const T = star.temp?.day || T_SUN;
  return { inner: Math.sqrt(L / seff(INNER, T)) * AU, outer: Math.sqrt(L / seff(OUTER, T)) * AU };
}

/**
 * Temperature (K) of a world at (x, y) lit by `stars`, with `bar` bars of air
 * (giants count as 1). Returns { mean, day, night, flux (Earth = 1), zone }
 * where zone is 'hot', 'habitable' or 'cold' (by flux against the brightest
 * star's habitable-zone limits).
 */
export function worldTemp(stars, x, y, bar = 1) {
  let t4 = 0, flux = 0, best = null, bestF = 0;
  for (const s of stars) {
    if (!s) continue;
    const d = Math.max(Math.hypot(s.x - x, s.y - y), s.radius * 1.01);
    const Ts = s.temp?.day || T_SUN;
    t4 += Ts ** 4 * (s.radius / (2 * d)) ** 2 * 0.7;
    const f = luminosity(s) / (d / AU) ** 2;
    flux += f;
    if (f > bestF) { bestF = f; best = s; }
  }
  if (!best) return null;
  const teq = t4 ** 0.25;
  const p = Math.max(0, bar);
  const tau = 0.75 * p ** 0.8;
  const mean = teq * (1 + 0.75 * tau) ** 0.25;
  const swing = (mean * 0.75) / (1 + 6 * p);
  const T = best.temp?.day || T_SUN;
  const zone = flux > seff(INNER, T) ? 'hot' : flux < seff(OUTER, T) ? 'cold' : 'habitable';
  return { mean, day: mean + swing * 0.6, night: Math.max(20, mean - swing), flux, zone };
}
