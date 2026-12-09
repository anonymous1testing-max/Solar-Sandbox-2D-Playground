// Solar Sandbox: Space — the real Solar System.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Sources: NASA/JPL planetary fact sheets and physical-parameter tables
// (gravitational parameters GM, equatorial radii, sidereal rotation periods,
// obliquities) and approximate J2000 mean orbital elements. Masses are derived
// from GM, which is known far more precisely than G or the masses alone, so
// surface gravity g = GM / R² matches the published values.
//
// Orbits are simulated in the ecliptic plane (inclinations are a few degrees
// for every planet, so this is a small approximation). Axial tilt and spin are
// used for the look of each world and for day and night on its surface.

import { AU } from '../core/units.js';

const KM = 1000;
const H = 3600;

/**
 * Fields:
 *  gm        gravitational parameter, m³/s²
 *  radius    equatorial radius, m (1-bar level for giant planets)
 *  parent    id of the body it orbits (null for the Sun)
 *  a, e      semi-major axis (m) and eccentricity of the orbit
 *  lonPeri   longitude of perihelion / periapsis, degrees
 *  meanLon   mean longitude at the start date, degrees
 *  retro     orbits backwards (Triton)
 *  rotH      sidereal rotation period, hours
 *  tilt      obliquity, degrees (> 90 means it spins backwards)
 *  atmo      { rho0: surface density kg/m³, H: scale height m, p0: pressure Pa } or null
 *  temp      { day, night } surface temperature, K
 *  kind      star | rocky | icy | gas | iceGiant — drives terrain and texture
 *  group     menu section
 */
export const SOLAR_SYSTEM = [
  {
    id: 'sun', name: 'Sun', group: 'star', kind: 'star', gm: 1.32712440018e20, radius: 695700 * KM,
    parent: null, rotH: 609.12, tilt: 7.25, temp: { day: 5772, night: 5772 },
    atmo: { rho0: 2e-4, H: 150 * KM, p0: 1.0e4 }, color: '#ffcc55',
    blurb: 'A G-type main-sequence star holding 99.86% of the Solar System\'s mass.',
  },
  {
    id: 'mercury', name: 'Mercury', group: 'inner', kind: 'rocky', gm: 2.2031868e13, radius: 2439.7 * KM,
    parent: 'sun', a: 0.38709893 * AU, e: 0.20563069, lonPeri: 77.456, meanLon: 252.251,
    rotH: 1407.6, tilt: 0.034, temp: { day: 700, night: 100 }, atmo: null, color: '#a8a39d',
    blurb: 'The smallest planet: cratered rock baking and freezing without an atmosphere.',
  },
  {
    id: 'venus', name: 'Venus', group: 'inner', kind: 'rocky', gm: 3.24858592e14, radius: 6051.8 * KM,
    parent: 'sun', a: 0.72333199 * AU, e: 0.00677323, lonPeri: 131.533, meanLon: 181.980,
    rotH: 5832.6, tilt: 177.36, temp: { day: 737, night: 737 },
    atmo: { rho0: 65, H: 15.9 * KM, p0: 9.2e6 }, color: '#e3bb76', clouds: 'thick',
    blurb: 'Crushing CO₂ air 92 times Earth\'s pressure; it spins slowly backwards.',
  },
  {
    id: 'earth', name: 'Earth', group: 'inner', kind: 'rocky', gm: 3.986004418e14, radius: 6378.137 * KM,
    parent: 'sun', a: 1.00000011 * AU, e: 0.01671022, lonPeri: 102.947, meanLon: 100.464,
    rotH: 23.9345, tilt: 23.44, temp: { day: 295, night: 281 },
    atmo: { rho0: 1.225, H: 8.5 * KM, p0: 101325 }, color: '#2f6fdc', ocean: true, clouds: 'earth',
    blurb: 'Home: liquid oceans, a nitrogen–oxygen atmosphere and plate tectonics.',
  },
  {
    id: 'moon', name: 'Moon', group: 'moon', kind: 'rocky', gm: 4.9048695e12, radius: 1738.1 * KM,
    parent: 'earth', a: 384399 * KM, e: 0.0549, lonPeri: 0, meanLon: 40,
    rotH: 655.72, tilt: 6.68, temp: { day: 390, night: 95 }, atmo: null, color: '#b9b6b0',
    blurb: 'Earth\'s tidally locked companion. You can jump six times higher here.',
  },
  {
    id: 'mars', name: 'Mars', group: 'inner', kind: 'rocky', gm: 4.282837e13, radius: 3396.2 * KM,
    parent: 'sun', a: 1.52366231 * AU, e: 0.09341233, lonPeri: 336.04, meanLon: 355.453,
    rotH: 24.6229, tilt: 25.19, temp: { day: 290, night: 170 },
    atmo: { rho0: 0.020, H: 11.1 * KM, p0: 610 }, color: '#c1440e',
    blurb: 'A cold desert with thin CO₂ air, polar ice caps and the tallest volcano known.',
  },
  {
    id: 'ceres', name: 'Ceres', group: 'dwarf', kind: 'icy', gm: 6.26325e10, radius: 487.3 * KM,
    parent: 'sun', a: 2.7675 * AU, e: 0.0758, lonPeri: 153.9, meanLon: 249.6,
    rotH: 9.074, tilt: 4, temp: { day: 235, night: 130 }, atmo: null, color: '#8b8b86',
    blurb: 'The largest object in the asteroid belt: a dwarf planet of rock and ice.',
  },
  {
    id: 'jupiter', name: 'Jupiter', group: 'outer', kind: 'gas', gm: 1.26686534e17, radius: 71492 * KM,
    parent: 'sun', a: 5.20336301 * AU, e: 0.04839266, lonPeri: 14.331, meanLon: 34.404,
    rotH: 9.925, tilt: 3.13, temp: { day: 165, night: 165 },
    atmo: { rho0: 0.16, H: 27 * KM, p0: 1e5 }, color: '#c99b6d',
    blurb: 'A gas giant with no solid surface. Gravity at its cloud tops is 2.5× Earth\'s.',
  },
  {
    id: 'io', name: 'Io', group: 'moon', kind: 'rocky', gm: 5.959916e12, radius: 1821.6 * KM,
    parent: 'jupiter', a: 421700 * KM, e: 0.0041, lonPeri: 0, meanLon: 10,
    rotH: 42.46, tilt: 0, temp: { day: 130, night: 90 }, atmo: null, color: '#e8d15a',
    blurb: 'The most volcanic world known, squeezed by Jupiter\'s tides.',
  },
  {
    id: 'europa', name: 'Europa', group: 'moon', kind: 'icy', gm: 3.202739e12, radius: 1560.8 * KM,
    parent: 'jupiter', a: 671034 * KM, e: 0.009, lonPeri: 0, meanLon: 120,
    rotH: 85.23, tilt: 0.1, temp: { day: 125, night: 86 }, atmo: null, color: '#cdbb9c',
    blurb: 'A cracked ice shell over a hidden salty ocean.',
  },
  {
    id: 'ganymede', name: 'Ganymede', group: 'moon', kind: 'icy', gm: 9.887834e12, radius: 2634.1 * KM,
    parent: 'jupiter', a: 1070412 * KM, e: 0.0013, lonPeri: 0, meanLon: 230,
    rotH: 171.7, tilt: 0.33, temp: { day: 152, night: 70 }, atmo: null, color: '#9c9389',
    blurb: 'The largest moon in the Solar System, bigger than Mercury.',
  },
  {
    id: 'callisto', name: 'Callisto', group: 'moon', kind: 'icy', gm: 7.179289e12, radius: 2410.3 * KM,
    parent: 'jupiter', a: 1882709 * KM, e: 0.0074, lonPeri: 0, meanLon: 320,
    rotH: 400.5, tilt: 0, temp: { day: 165, night: 80 }, atmo: null, color: '#6f665c',
    blurb: 'An ancient, heavily cratered ball of ice and rock.',
  },
  {
    id: 'saturn', name: 'Saturn', group: 'outer', kind: 'gas', gm: 3.7931187e16, radius: 60268 * KM,
    parent: 'sun', a: 9.53707032 * AU, e: 0.0541506, lonPeri: 93.057, meanLon: 49.944,
    rotH: 10.656, tilt: 26.73, temp: { day: 134, night: 134 },
    atmo: { rho0: 0.19, H: 59.5 * KM, p0: 1e5 }, color: '#e3cf97',
    rings: { inner: 1.239, outer: 2.27, color: '#d8c79a' },
    blurb: 'Less dense than water, with the most spectacular rings.',
  },
  {
    id: 'titan', name: 'Titan', group: 'moon', kind: 'icy', gm: 8.978138e12, radius: 2574.7 * KM,
    parent: 'saturn', a: 1221870 * KM, e: 0.0288, lonPeri: 0, meanLon: 200,
    rotH: 382.68, tilt: 0.3, temp: { day: 94, night: 94 },
    atmo: { rho0: 5.4, H: 40 * KM, p0: 146700 }, color: '#d9a648', clouds: 'haze',
    blurb: 'A moon with a thick nitrogen atmosphere and lakes of liquid methane.',
  },
  {
    id: 'uranus', name: 'Uranus', group: 'outer', kind: 'iceGiant', gm: 5.793939e15, radius: 25559 * KM,
    parent: 'sun', a: 19.19126393 * AU, e: 0.04716771, lonPeri: 173.005, meanLon: 313.232,
    rotH: 17.24, tilt: 97.77, temp: { day: 76, night: 76 },
    atmo: { rho0: 0.42, H: 27.7 * KM, p0: 1e5 }, color: '#9fe3ea',
    rings: { inner: 1.64, outer: 2.0, color: '#7fa7ad' },
    blurb: 'An ice giant knocked onto its side: it rolls around the Sun.',
  },
  {
    id: 'neptune', name: 'Neptune', group: 'outer', kind: 'iceGiant', gm: 6.836529e15, radius: 24764 * KM,
    parent: 'sun', a: 30.06896348 * AU, e: 0.00858587, lonPeri: 48.124, meanLon: 304.880,
    rotH: 16.11, tilt: 28.32, temp: { day: 72, night: 72 },
    atmo: { rho0: 0.45, H: 19.7 * KM, p0: 1e5 }, color: '#3f63d8',
    blurb: 'The windiest planet: storms blow at over 2,000 km/h.',
  },
  {
    id: 'triton', name: 'Triton', group: 'moon', kind: 'icy', gm: 1.4276e12, radius: 1353.4 * KM,
    parent: 'neptune', a: 354759 * KM, e: 0.000016, lonPeri: 0, meanLon: 90, retro: true,
    rotH: 141.04, tilt: 0, temp: { day: 38, night: 38 }, atmo: null, color: '#d6c8c0',
    blurb: 'Orbits backwards: probably a captured dwarf planet, with nitrogen geysers.',
  },
  {
    id: 'pluto', name: 'Pluto', group: 'dwarf', kind: 'icy', gm: 8.6996e11, radius: 1188.3 * KM,
    parent: 'sun', a: 39.48168677 * AU, e: 0.24880766, lonPeri: 224.067, meanLon: 238.929,
    rotH: 153.29, tilt: 122.53, temp: { day: 55, night: 33 }, atmo: null, color: '#cbb59b',
    blurb: 'A dwarf planet with nitrogen-ice plains and a heart-shaped glacier.',
  },
  {
    id: 'charon', name: 'Charon', group: 'moon', kind: 'icy', gm: 1.0588e11, radius: 606 * KM,
    parent: 'pluto', a: 19591 * KM, e: 0.0002, lonPeri: 0, meanLon: 0,
    rotH: 153.29, tilt: 0, temp: { day: 53, night: 40 }, atmo: null, color: '#9d958e',
    blurb: 'Pluto\'s huge moon: the two always show each other the same face.',
  },
  {
    id: 'eris', name: 'Eris', group: 'dwarf', kind: 'icy', gm: 1.108e12, radius: 1163 * KM,
    parent: 'sun', a: 67.864 * AU, e: 0.43607, lonPeri: 187.6, meanLon: 31.6,
    rotH: 378.9, tilt: 0, temp: { day: 42, night: 30 }, atmo: null, color: '#e6e4e1',
    blurb: 'A distant icy dwarf planet almost as big as Pluto.',
  },
];

export const GROUPS = [
  { id: 'star', label: 'Sun' },
  { id: 'inner', label: 'Inner planets' },
  { id: 'moon', label: 'Moons' },
  { id: 'outer', label: 'Giant planets' },
  { id: 'dwarf', label: 'Dwarf planets' },
];

export function getBodyData(id) {
  return SOLAR_SYSTEM.find((b) => b.id === id) || null;
}

/** Starting templates for the "Build your own" creator. */
// Starting points for the build tray. Masses in Earth masses (mE) or Sun
// masses (mS); "look" borrows a real world's terrain, bands or clouds so
// the result looks like a real place, not a flat-coloured ball.
export const TEMPLATES = [
  { id: 'earthlike', label: 'Earth-like', tray: 'Earth-like', group: 'planet', kind: 'rocky', radiusKm: 6371, mE: 1, color: '#3f6fb5', atmo: 1, ocean: true, cloudCover: 0.45, rotH: 24, tilt: 23 },
  { id: 'super', label: 'Super-Earth', tray: 'Super-Earth', group: 'planet', kind: 'rocky', radiusKm: 9500, mE: 5, color: '#4f8a6b', atmo: 3, ocean: true, cloudCover: 0.6, rotH: 30, tilt: 12 },
  { id: 'desert', label: 'Desert world', tray: 'Desert', group: 'planet', kind: 'rocky', radiusKm: 3390, mE: 0.107, color: '#c1683c', atmo: 0.006, rotH: 24.6, tilt: 25, look: 'mars' },
  { id: 'cloudy', label: 'Cloud-wrapped world', tray: 'Cloudy', group: 'planet', kind: 'rocky', radiusKm: 6052, mE: 0.815, color: '#e3c27a', atmo: 92, rotH: 2802, tilt: 177, look: 'venus', clouds: 'thick' },
  { id: 'rocky', label: 'Barren rock', tray: 'Barren', group: 'planet', kind: 'rocky', radiusKm: 2440, mE: 0.055, color: '#8c8580', atmo: 0, rotH: 1408, tilt: 0, look: 'mercury' },
  { id: 'moon', label: 'Cratered moon', tray: 'Moon', group: 'small', kind: 'rocky', radiusKm: 1737, mE: 0.0123, color: '#9c9389', atmo: 0, rotH: 655, tilt: 6.7, look: 'moon' },
  { id: 'volcanic', label: 'Volcanic moon', tray: 'Volcanic', group: 'small', kind: 'rocky', radiusKm: 1822, mE: 0.015, color: '#d8c45a', atmo: 0, rotH: 42.5, tilt: 0, look: 'io' },
  { id: 'ice', label: 'Ice moon', tray: 'Ice moon', group: 'small', kind: 'icy', radiusKm: 1561, mE: 0.008, color: '#d9e6ef', atmo: 0, rotH: 85, tilt: 0, look: 'europa' },
  { id: 'dwarf', label: 'Dwarf planet', tray: 'Dwarf', group: 'small', kind: 'icy', radiusKm: 1188, mE: 0.0022, color: '#c9b49a', atmo: 0, rotH: 153, tilt: 120, look: 'pluto' },
  { id: 'asteroid', label: 'Asteroid', tray: 'Asteroid', group: 'small', kind: 'rocky', radiusKm: 260, mE: 4.3e-5, color: '#7d7468', atmo: 0, rotH: 5.3, tilt: 4, look: 'ceres' },
  { id: 'gas', label: 'Gas giant', tray: 'Gas giant', group: 'giant', kind: 'gas', radiusKm: 69911, mE: 317.8, color: '#d9a066', atmo: 1, rotH: 9.93, tilt: 3, look: 'jupiter' },
  { id: 'ringed', label: 'Ringed giant', tray: 'Ringed', group: 'giant', kind: 'gas', radiusKm: 58232, mE: 95.2, color: '#e3cf9a', atmo: 1, rotH: 10.7, tilt: 26.7, look: 'saturn', rings: { inner: 1.24, outer: 2.27, color: '#d8c9a3' }, flatten: 0.098 },
  { id: 'icegiant', label: 'Ice giant', tray: 'Ice giant', group: 'giant', kind: 'iceGiant', radiusKm: 24622, mE: 17.15, color: '#4a72e0', atmo: 1, rotH: 16.1, tilt: 28, look: 'neptune' },
  { id: 'reddwarf', label: 'Red dwarf', tray: 'Red dwarf', group: 'star', kind: 'star', radiusKm: 210000, mS: 0.2, tempK: 3200, color: '#ff7a45', rotH: 900 },
  { id: 'star', label: 'Sun-like star', tray: 'Sun-like', group: 'star', kind: 'star', radiusKm: 695700, mS: 1, tempK: 5772, color: '#ffcc55', rotH: 609 },
  { id: 'bluegiant', label: 'Blue giant', tray: 'Blue giant', group: 'star', kind: 'star', radiusKm: 4.9e6, mS: 16, tempK: 22000, color: '#9bb7ff', rotH: 60 },
  { id: 'whitedwarf', label: 'White dwarf', tray: 'White dwarf', group: 'star', kind: 'star', radiusKm: 7000, mS: 0.6, tempK: 15000, color: '#e8f0ff', rotH: 1 },
];
