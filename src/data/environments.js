// Solar Sandbox 2D — environments (worlds you can build and test in).
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Terrain is a list of closed polygons (solid ground). They become static chain
// loops in the physics world and filled shapes in the renderer.

import { rng } from '../core/math.js';

const FLOOR = -80; // bottom of terrain polygons

/** Build a solid terrain polygon from a height function sampled over [x0, x1]. */
export function heightfieldPolygon(x0, x1, step, heightAt, bottom = FLOOR) {
  const top = [];
  for (let x = x0; x <= x1 + 1e-9; x += step) top.push({ x: +x.toFixed(3), y: +heightAt(x).toFixed(3) });
  // Counter-clockwise: bottom-left -> bottom-right -> surface right-to-left.
  return [{ x: x0, y: bottom }, { x: x1, y: bottom }, ...top.reverse()];
}

/** Span of the precomputed ground polygon for endless worlds (rule checks, tests). */
export const ENDLESS_SPAN = [-400, 600];

/**
 * Ground for an endless world. The returned polygon covers ENDLESS_SPAN and is
 * flagged `heightfield`, so the simulation streams the real ground in chunks
 * from `groundAt` and the renderer draws it fresh for the visible area instead.
 */
export function endlessGround(heightAt) {
  const poly = heightfieldPolygon(ENDLESS_SPAN[0], ENDLESS_SPAN[1], 1, heightAt);
  poly.heightfield = true;
  return poly;
}

export function rectPolygon(x0, y0, x1, y1) {
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

const smoothstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Rising walls at the edges of a level keep contraptions inside. */
const edgeWalls = (x, x0, x1, h = 30) => h * (smoothstep(x0 + 12, x0, x) + smoothstep(x1 - 12, x1, x));

function meadowHeight(x) {
  const flat = smoothstep(18, 40, Math.abs(x));
  let y = flat * (1.6 * Math.sin(x * 0.075) + 0.7 * Math.sin(x * 0.21 + 1.3) + 0.25 * Math.sin(x * 0.6));
  // A launch ramp
  if (x > 70 && x < 82) y += (x - 70) * 0.35;
  if (x >= 82 && x < 84) y += 4.2 * (1 - (x - 82) / 2);
  return y;
}

function moonHeight(x) {
  let y = 0.8 * Math.sin(x * 0.05) + 0.4 * Math.sin(x * 0.17 + 2);
  y *= smoothstep(10, 30, Math.abs(x));
  for (const [cx, r, d] of [[38, 7, 2.2], [75, 11, 3.2], [118, 6, 1.8], [-45, 9, 2.6]]) {
    const t = Math.abs(x - cx) / r;
    if (t < 1) y -= d * (1 - t * t);
    else if (t < 1.35) y += d * 0.35 * (1 - (t - 1) / 0.35); // crater rim
  }
  return y;
}

function marsHeight(x) {
  let y = 1.8 * Math.sin(x * 0.045 + 0.4) + 0.9 * Math.sin(x * 0.13) + 0.3 * Math.sin(x * 0.41);
  y *= smoothstep(12, 34, Math.abs(x));
  return y;
}

function sketchHeight(x) {
  // Flat page in the middle, lazy doodled hills further out.
  let y = 1.5 * Math.sin(x * 0.065 + 0.8) + 0.55 * Math.sin(x * 0.21);
  y *= smoothstep(10, 28, Math.abs(x));
  return y;
}

function canyonHeight(x) {
  if (x < -7) return edgeWalls(x, -80, 120);
  if (x > 7) return edgeWalls(x, -80, 120);
  return -40;
}

export const ENVIRONMENTS = {
  sketchbook: {
    id: 'sketchbook',
    label: 'Sketchbook',
    planet: 'Earth',
    gravity: 9.8,
    friction: 0.9,
    // Drawn as a lined notebook page with pencil-hatched ground (background.js).
    sketch: true,
    sky: ['#fbf7ec', '#f1e9d6'],
    ground: { fill: '#efe3c8', top: '#7cc36a', edge: '#37342f' },
    hills: null,
    stars: false,
    sun: { x: 0.66, y: 0.1, r: 24, color: '#ffd34d' },
    spawn: { x: 0, y: 3 },
    killY: -70,
    endless: true,
    terrain: () => [endlessGround(sketchHeight)],
    groundAt: sketchHeight,
  },
  meadow: {
    id: 'meadow',
    label: 'Green Meadow',
    planet: 'Earth',
    gravity: 9.8,
    friction: 0.9,
    sky: ['#7ec8f2', '#d7f0ff'],
    ground: { fill: '#6a4a2c', top: '#5fb043', edge: '#3f7d2b' },
    hills: ['#9fd39a', '#79bd72'],
    stars: false,
    sun: { x: 0.8, y: 0.18, r: 34, color: '#fff3b0' },
    spawn: { x: 0, y: 3 },
    killY: -70,
    endless: true,
    terrain: () => [endlessGround(meadowHeight)],
    groundAt: meadowHeight,
  },
  canyon: {
    id: 'canyon',
    label: 'Dusty Canyon',
    planet: 'Earth',
    gravity: 9.8,
    friction: 0.9,
    sky: ['#f0a86a', '#fde3c0'],
    ground: { fill: '#8c4f2b', top: '#c98a4b', edge: '#6b3a1e' },
    hills: ['#e2a97c', '#c98a63'],
    stars: false,
    sun: { x: 0.25, y: 0.22, r: 40, color: '#fff0d0' },
    spawn: { x: 0, y: 3 },
    killY: -70,
    terrain: () => [
      heightfieldPolygon(-80, -7, 1, (x) => canyonHeight(x)),
      heightfieldPolygon(7, 120, 1, (x) => canyonHeight(x)),
      rectPolygon(-7.5, FLOOR, 7.5, -40),
    ],
    groundAt: canyonHeight,
  },
  moon: {
    id: 'moon',
    label: 'Lunar Highlands',
    planet: 'Moon',
    gravity: 1.62,
    friction: 0.7,
    sky: ['#05060c', '#141a2c'],
    ground: { fill: '#5d5f66', top: '#a9abb2', edge: '#7c7e85' },
    hills: ['#2b2d36', '#3b3e48'],
    stars: true,
    earth: { x: 0.78, y: 0.2, r: 30 },
    spawn: { x: 0, y: 3 },
    killY: -70,
    endless: true,
    terrain: () => [endlessGround(moonHeight)],
    groundAt: moonHeight,
  },
  mars: {
    id: 'mars',
    label: 'Red Dunes',
    planet: 'Mars',
    gravity: 3.71,
    friction: 0.85,
    sky: ['#c9825a', '#f2c9a0'],
    ground: { fill: '#7a3420', top: '#c0603a', edge: '#93432a' },
    hills: ['#d99372', '#b8694a'],
    stars: false,
    sun: { x: 0.7, y: 0.15, r: 18, color: '#fff7e8' },
    spawn: { x: 0, y: 3 },
    killY: -70,
    endless: true,
    terrain: () => {
      const r = rng(7);
      const polys = [endlessGround(marsHeight)];
      // Scattered boulders sitting on the surface
      for (const bx of [24, 47, 63, 101, 137, 170]) {
        // Capped so every boulder can be climbed by a well-built rover.
        const s = Math.min(0.6 + r() * 0.9, 1.05), gy = marsHeight(bx);
        polys.push([
          { x: bx - s, y: gy - 0.3 }, { x: bx + s, y: gy - 0.3 }, { x: bx + s * 0.7, y: gy + s * 0.9 },
          { x: bx - s * 0.2, y: gy + s * 1.2 }, { x: bx - s * 0.9, y: gy + s * 0.6 },
        ]);
      }
      return polys;
    },
    groundAt: marsHeight,
  },
  orbit: {
    id: 'orbit',
    label: 'Orbital Lab',
    planet: 'Space station',
    gravity: 0,
    friction: 0.5,
    sky: ['#0b1022', '#1b2445'],
    ground: { fill: '#39425c', top: '#8b97b8', edge: '#5b6787' },
    hills: null,
    stars: true,
    interior: true,
    spawn: { x: 0, y: 0 },
    killY: -200,
    terrain: () => [
      rectPolygon(-40, -22, 40, -18), // floor
      rectPolygon(-40, 18, 40, 22), // ceiling
      rectPolygon(-44, -22, -40, 22), // left wall
      rectPolygon(40, -22, 44, 22), // right wall
    ],
    groundAt: () => -18,
  },
  workshop: {
    id: 'workshop',
    label: 'Workshop',
    planet: 'Earth',
    gravity: 9.8,
    friction: 0.8,
    sky: ['#d9d4c7', '#efebe1'],
    ground: { fill: '#5f6670', top: '#8b939c', edge: '#4a5058' },
    hills: null,
    stars: false,
    interior: true,
    spawn: { x: 0, y: 3 },
    killY: -70,
    terrain: () => [
      rectPolygon(-30, -6, 30, 0), // floor
      rectPolygon(-34, -6, -30, 24), // left wall
      rectPolygon(30, -6, 34, 24), // right wall
    ],
    groundAt: () => 0,
  },
};

export const ENVIRONMENT_IDS = Object.keys(ENVIRONMENTS);

export function getEnvironment(id) {
  return ENVIRONMENTS[id] || ENVIRONMENTS.meadow;
}
