// Solar Sandbox 2D — challenge definitions and rule checks.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// A challenge = environment + build zone + rules + optional objects + a goal.
//
// goal.type:
//   'reach'  — the subject (any player part, or an object) stays inside `zone`
//              for `hold` seconds.
// rules:
//   pins: 'anywhere' | 'terrain' | 'none'   where background pins are allowed
//   fixed: boolean                          whether "Fixed in place" parts are allowed
//   budget: number                          max build cost (see contraptionCost)
//   parts: [types]                          allowed part types (all when omitted)
//   bolts: 'rigid' | 'breakable'            breakable = every Bolt acts as a breakable weld

import { MATERIALS } from './materials.js';
import { PART_TYPES, partArea } from './partTypes.js';
import { pointInPolygon } from '../core/math.js';
import { getEnvironment } from './environments.js';

export const MATERIAL_COST = { wood: 10, steel: 40, rubber: 14, foam: 6, ice: 8, glass: 12 };
export const CONNECTOR_COST = { hinge: 4, motor: 18, weld: 2, axle: 24, rope: 3, spring: 8 };

export function partCost(p) {
  let c = Math.max(0.05, partArea(p)) * (MATERIAL_COST[p.material] ?? 10);
  if (p.type === 'thruster') c += 25 + (p.power || 0) / 8;
  return c;
}

export function contraptionCost(contraption) {
  let cost = 0;
  for (const p of contraption.parts) cost += partCost(p);
  for (const j of contraption.joints) {
    cost += CONNECTOR_COST[j.type] ?? 5;
    if (j.type === 'rope') cost += (j.length || 0) * 0.5;
  }
  return Math.round(cost);
}

export const CHALLENGES = [
  {
    id: 'first-drive',
    name: 'First Drive',
    environment: 'meadow',
    brief: 'Build a vehicle and drive it to the flag over the hills.',
    hint: 'A beam, two wheels and a Motor on each wheel. Hold ▶ on Control 1 to drive.',
    buildZone: { x0: -8, y0: -0.5, x1: 8, y1: 6 },
    rules: { pins: 'none', fixed: false },
    goal: { type: 'reach', subject: 'contraption', zone: { x0: 52, y0: -5, x1: 60, y1: 12 }, hold: 0.5, label: 'Reach the flag' },
    camera: { x: 0, y: 2, zoom: 40 },
  },
  {
    id: 'mind-the-gap',
    name: 'Mind the Gap',
    environment: 'canyon',
    brief: 'The delivery cart drives off by itself. Build a bridge so it reaches the far side.',
    hint: 'Pin beams to the cliff tops with Hinges, join planks with Hinges, and keep it under budget.',
    buildZone: { x0: -11, y0: -14, x1: 11, y1: 3 },
    rules: { pins: 'terrain', fixed: false, budget: 240, parts: ['beam', 'block', 'wedge'], bolts: 'breakable' },
    objects: [{ id: 'cart', type: 'cart', x: -16, y: 0.9, w: 2.6, h: 0.5, r: 0.45, mass: 60, drive: 6, delay: 1 }],
    goal: { type: 'reach', subject: 'object:cart', zone: { x0: 14, y0: -1, x1: 24, y1: 8 }, hold: 0.5, failBelow: -8, label: 'Get the cart across' },
    camera: { x: 0, y: 0, zoom: 26 },
  },
  {
    id: 'hill-climb',
    name: 'Hill Climber',
    environment: 'meadow',
    brief: 'Reach the top of the launch ramp and fly past it.',
    hint: 'Grippy rubber wheels, a low center of mass and plenty of torque help. Shock axles soak up bumps.',
    buildZone: { x0: -8, y0: -0.5, x1: 8, y1: 6 },
    rules: { pins: 'none', fixed: false },
    goal: { type: 'reach', subject: 'contraption', zone: { x0: 88, y0: -10, x1: 110, y1: 30 }, hold: 0.3, label: 'Clear the ramp' },
    camera: { x: 0, y: 2, zoom: 40 },
  },
  {
    id: 'moon-hop',
    name: 'Moon Hop',
    environment: 'moon',
    extraTerrain: [[{ x: 20, y: -5 }, { x: 40, y: -5 }, { x: 40, y: 14 }, { x: 24, y: 14 }, { x: 22, y: 13 }]],
    brief: 'A tall mesa blocks the way. Use thrusters to land on top of it.',
    hint: 'Thrusters push toward their nose. Two thrusters on separate controls let you steer.',
    buildZone: { x0: -6, y0: -0.5, x1: 6, y1: 6 },
    rules: { pins: 'none', fixed: false },
    goal: { type: 'reach', subject: 'contraption', zone: { x0: 24, y0: 14, x1: 40, y1: 22 }, hold: 2, label: 'Land on the mesa' },
    camera: { x: 4, y: 4, zoom: 30 },
  },
  {
    id: 'crate-lift',
    name: 'Crate Lift',
    environment: 'workshop',
    extraTerrain: [[{ x: 12, y: 6 }, { x: 30, y: 6 }, { x: 30, y: 6.6 }, { x: 12, y: 6.6 }]],
    brief: 'Get the crate up onto the high shelf.',
    hint: 'A motorized arm, a catapult or a lift all work. Background pins are allowed here.',
    buildZone: { x0: -12, y0: 0, x1: 11, y1: 12 },
    rules: { pins: 'anywhere', fixed: true },
    objects: [{ id: 'crate', type: 'crate', x: 2, y: 0.4, w: 0.8, h: 0.8, mass: 4 }],
    goal: { type: 'reach', subject: 'object:crate', zone: { x0: 12, y0: 6.6, x1: 29.5, y1: 9 }, hold: 1.5, label: 'Crate on the shelf' },
    camera: { x: 4, y: 5, zoom: 28 },
  },
  {
    id: 'mars-express',
    name: 'Mars Express',
    environment: 'mars',
    brief: 'Deliver the sample canister to the landing pad without dropping it.',
    hint: 'Build a cargo bed with side walls. Low gravity makes it easy to bounce things off.',
    buildZone: { x0: -8, y0: -0.5, x1: 8, y1: 6 },
    rules: { pins: 'none', fixed: false },
    objects: [{ id: 'sample', type: 'ball', x: 0, y: 4.5, r: 0.35, mass: 3 }],
    goal: { type: 'reach', subject: 'object:sample', zone: { x0: 78, y0: -10, x1: 86, y1: 20 }, hold: 1, label: 'Deliver the sample' },
    camera: { x: 0, y: 2, zoom: 40 },
  },
  {
    id: 'zero-g-dock',
    name: 'Zero-G Docking',
    environment: 'orbit',
    extraTerrain: [[{ x: 28, y: -6 }, { x: 40, y: -6 }, { x: 40, y: 6 }, { x: 28, y: 6 }, { x: 28, y: 4 }, { x: 38, y: 4 }, { x: 38, y: -4 }, { x: 28, y: -4 }]],
    brief: 'No gravity! Push the supply pod into the docking bay on the right.',
    hint: 'Every push has an equal and opposite reaction. Fire short bursts and brake before you arrive.',
    buildZone: { x0: -30, y0: -6, x1: -14, y1: 6 },
    rules: { pins: 'none', fixed: false },
    objects: [{ id: 'pod', type: 'crate', x: -8, y: 0, w: 1.6, h: 1.2, mass: 30 }],
    goal: { type: 'reach', subject: 'object:pod', zone: { x0: 29, y0: -4, x1: 38, y1: 4 }, hold: 1, label: 'Pod in the bay' },
    camera: { x: -10, y: 0, zoom: 18 },
  },
];

export function getChallenge(id) {
  return CHALLENGES.find((c) => c.id === id) || null;
}

/** Terrain polygons for an environment plus a challenge's additions. */
export function terrainFor(environmentId, challenge) {
  const env = getEnvironment(environmentId);
  const polys = env.terrain();
  if (challenge?.extraTerrain) polys.push(...challenge.extraTerrain.map((p) => p.map((v) => ({ ...v }))));
  return polys;
}

export function insideTerrain(x, y, polys, tol = 0.35) {
  for (const poly of polys) {
    if (pointInPolygon(x, y, poly)) return true;
    // tolerance: also accept points just above the surface
    if (pointInPolygon(x, y - tol, poly)) return true;
  }
  return false;
}

/**
 * Check a contraption against a challenge's rules.
 * Returns a list of { message, partId?, jointId? }.
 */
export function checkRules(contraption, challenge) {
  const problems = [];
  if (!challenge) return problems;
  const rules = challenge.rules || {};
  const zone = challenge.buildZone;
  const polys = terrainFor(challenge.environment, challenge);
  if (contraption.parts.length === 0) problems.push({ message: 'Build something first!' });
  for (const p of contraption.parts) {
    if (rules.parts && !rules.parts.includes(p.type)) {
      problems.push({ message: `${PART_TYPES[p.type].label} parts are not allowed in this challenge.`, partId: p.id });
    }
    if (p.fixed && !rules.fixed) {
      problems.push({ message: 'Fixed parts are not allowed in this challenge.', partId: p.id });
    }
    if (zone) {
      const b = contraption.partAABB(p);
      const eps = 0.01;
      if (b.x0 < zone.x0 - eps || b.x1 > zone.x1 + eps || b.y0 < zone.y0 - eps || b.y1 > zone.y1 + eps) {
        problems.push({ message: 'A part is outside the build zone.', partId: p.id });
      }
    }
  }
  for (const j of contraption.joints) {
    const pts = contraption.jointWorldPoints(j);
    const bgPoints = [];
    if (j.pb) {
      if (j.a === null) bgPoints.push(pts[0]);
      if (j.b === null) bgPoints.push(pts[1]);
    } else if (j.b === null) {
      bgPoints.push(pts[0]);
    }
    for (const pt of bgPoints) {
      if (rules.pins === 'none') {
        problems.push({ message: 'Background pins are not allowed in this challenge.', jointId: j.id });
      } else if (rules.pins === 'terrain' && !insideTerrain(pt.x, pt.y, polys)) {
        problems.push({ message: 'Pins must be placed on solid ground in this challenge.', jointId: j.id });
      }
    }
  }
  if (rules.budget) {
    const cost = contraptionCost(contraption);
    if (cost > rules.budget) problems.push({ message: `Over budget: ${cost} / ${rules.budget}.` });
  }
  return problems;
}

export { MATERIALS };
