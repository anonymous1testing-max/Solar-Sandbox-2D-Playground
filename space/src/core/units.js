// Solar Sandbox: Space — physical constants and number formatting.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Everything in the simulation is SI: meters, kilograms, seconds, radians.

export const G = 6.6743e-11; // m³ kg⁻¹ s⁻²
export const AU = 1.495978707e11; // m
export const DAY = 86400; // s
export const HOUR = 3600; // s
export const YEAR = 365.25 * DAY; // s (Julian year)
export const EARTH_MASS = 5.9722e24; // kg
export const SUN_MASS = 1.98847e30; // kg
export const EARTH_RADIUS = 6.3781e6; // m (equatorial)
export const G0 = 9.80665; // standard gravity, m/s²
export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

/** Keep an angle in [-π, π). */
export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

function trim(n, digits) {
  return Number(n.toPrecision(digits)).toLocaleString('en-US', { maximumFractionDigits: 6 });
}

/** Distance with a sensible unit: m, km, million km or AU. */
export function fmtDistance(m) {
  const a = Math.abs(m);
  if (a < 1000) return `${trim(m, 3)} m`;
  if (a < 1e9) return `${trim(m / 1000, 4)} km`;
  if (a < 0.1 * AU) return `${trim(m / 1e9, 3)} million km`;
  return `${trim(m / AU, 4)} AU`;
}

export function fmtSpeed(v) {
  const a = Math.abs(v);
  if (a < 1000) return `${trim(v, 3)} m/s`;
  return `${trim(v / 1000, 3)} km/s`;
}

export function fmtDuration(s) {
  const a = Math.abs(s);
  if (a < 120) return `${trim(s, 3)} s`;
  if (a < 2 * HOUR) return `${trim(s / 60, 3)} min`;
  if (a < 2 * DAY) return `${trim(s / HOUR, 3)} h`;
  if (a < 2 * YEAR) return `${trim(s / DAY, 4)} days`;
  return `${trim(s / YEAR, 4)} years`;
}

export function fmtMass(kg) {
  if (kg >= 0.01 * SUN_MASS) return `${trim(kg / SUN_MASS, 4)} Suns`;
  if (kg >= 1e-4 * EARTH_MASS) return `${trim(kg / EARTH_MASS, 4)} Earths`;
  return `${trim(kg, 3)} kg`;
}

/** Temperature in kelvin shown as °C and °F. */
export function fmtTemp(k) {
  const c = k - 273.15;
  return `${Math.round(c)} °C / ${Math.round(c * 1.8 + 32)} °F`;
}

export function fmtAccel(a) {
  return `${trim(a, 3)} m/s² (${trim(a / G0, 3)} g)`;
}
