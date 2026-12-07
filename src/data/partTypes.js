// Solar Sandbox 2D — part and connector definitions.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// A "part" is a solid component (beam, wheel, ...). A "connector" (stored in the
// contraption's `joints` list) links two parts, or a part and the background.

import { MATERIAL_IDS } from './materials.js';

export const CHANNELS = ['always', '1', '2', '3', '4'];
export const CHANNEL_LABELS = { always: 'Always on', 1: 'Control 1', 2: 'Control 2', 3: 'Control 3', 4: 'Control 4' };

const materialProp = { key: 'material', label: 'Material', kind: 'material', options: MATERIAL_IDS };
const commonPartProps = [
  materialProp,
  { key: 'fixed', label: 'Fixed in place', kind: 'bool' },
  { key: 'selfCollide', label: 'Collides with own parts', kind: 'bool' },
];
const channelProp = { key: 'channel', label: 'Control', kind: 'select', options: CHANNELS };

export const PART_TYPES = {
  beam: {
    label: 'Beam',
    shape: 'box',
    defaults: { w: 2, h: 0.2, material: 'wood' },
    limits: { w: [0.2, 16], h: [0.08, 1.2] },
    props: [
      { key: 'w', label: 'Length', kind: 'range', min: 0.2, max: 16, step: 0.1, unit: 'm' },
      { key: 'h', label: 'Thickness', kind: 'range', min: 0.08, max: 1.2, step: 0.02, unit: 'm' },
      ...commonPartProps,
    ],
  },
  block: {
    label: 'Block',
    shape: 'box',
    defaults: { w: 1, h: 1, material: 'wood' },
    limits: { w: [0.2, 10], h: [0.2, 10] },
    props: [
      { key: 'w', label: 'Width', kind: 'range', min: 0.2, max: 10, step: 0.1, unit: 'm' },
      { key: 'h', label: 'Height', kind: 'range', min: 0.2, max: 10, step: 0.1, unit: 'm' },
      ...commonPartProps,
    ],
  },
  wedge: {
    label: 'Wedge',
    shape: 'wedge',
    defaults: { w: 1.2, h: 0.8, material: 'wood', flip: false },
    limits: { w: [0.2, 10], h: [0.2, 10] },
    props: [
      { key: 'w', label: 'Width', kind: 'range', min: 0.2, max: 10, step: 0.1, unit: 'm' },
      { key: 'h', label: 'Height', kind: 'range', min: 0.2, max: 10, step: 0.1, unit: 'm' },
      { key: 'flip', label: 'Mirror', kind: 'bool' },
      ...commonPartProps,
    ],
  },
  wheel: {
    label: 'Wheel',
    shape: 'circle',
    defaults: { r: 0.5, material: 'rubber' },
    limits: { r: [0.1, 4] },
    props: [
      { key: 'r', label: 'Radius', kind: 'range', min: 0.1, max: 4, step: 0.05, unit: 'm' },
      ...commonPartProps,
    ],
  },
  ball: {
    label: 'Ball',
    shape: 'circle',
    defaults: { r: 0.3, material: 'steel' },
    limits: { r: [0.08, 4] },
    props: [
      { key: 'r', label: 'Radius', kind: 'range', min: 0.08, max: 4, step: 0.02, unit: 'm' },
      ...commonPartProps,
    ],
  },
  thruster: {
    label: 'Thruster',
    shape: 'box',
    defaults: { w: 0.4, h: 0.7, material: 'steel', power: 40, channel: '2' },
    limits: { w: [0.2, 1.5], h: [0.3, 2.5], power: [0, 2000] },
    props: [
      { key: 'power', label: 'Thrust', kind: 'range', min: 0, max: 2000, step: 5, unit: 'N' },
      channelProp,
      { key: 'w', label: 'Width', kind: 'range', min: 0.2, max: 1.5, step: 0.05, unit: 'm' },
      { key: 'h', label: 'Length', kind: 'range', min: 0.3, max: 2.5, step: 0.05, unit: 'm' },
      ...commonPartProps,
    ],
  },
};

const motorProps = [
  { key: 'speed', label: 'Speed', kind: 'range', min: 0, max: 40, step: 0.5, unit: 'rad/s' },
  { key: 'torque', label: 'Torque', kind: 'range', min: 0, max: 4000, step: 10, unit: 'N·m' },
  channelProp,
  { key: 'reverse', label: 'Reverse direction', kind: 'bool' },
  { key: 'idle', label: 'When idle', kind: 'select', options: ['hold', 'free'] },
];
const unbreakableProp = { key: 'unbreakable', label: 'Unbreakable', kind: 'bool' };

export const CONNECTOR_TYPES = {
  hinge: {
    label: 'Hinge',
    points: 1,
    defaults: { unbreakable: false },
    breakForce: 1500,
    props: [unbreakableProp],
  },
  motor: {
    label: 'Motor',
    points: 1,
    defaults: { speed: 8, torque: 120, channel: '1', reverse: false, idle: 'hold', unbreakable: false },
    breakForce: 1600,
    props: [...motorProps, unbreakableProp],
  },
  weld: {
    label: 'Bolt',
    points: 1,
    defaults: { rigid: true },
    breakForce: 2000,
    props: [{ key: 'rigid', label: 'Rigid (never breaks)', kind: 'bool' }],
  },
  axle: {
    label: 'Shock axle',
    points: 1,
    defaults: {
      speed: 8, torque: 120, channel: '1', reverse: false, idle: 'free',
      frequency: 4, damping: 0.6, axis: Math.PI / 2, unbreakable: false,
    },
    breakForce: 1600,
    props: [
      { key: 'frequency', label: 'Spring stiffness', kind: 'range', min: 0.5, max: 15, step: 0.5, unit: 'Hz' },
      { key: 'damping', label: 'Damping', kind: 'range', min: 0, max: 1.5, step: 0.05 },
      ...motorProps,
      unbreakableProp,
    ],
  },
  rope: {
    label: 'Rope',
    points: 2,
    defaults: { length: 2 },
    breakForce: 1000,
    limits: { length: [0.1, 60] },
    props: [
      { key: 'length', label: 'Length', kind: 'range', min: 0.1, max: 60, step: 0.1, unit: 'm' },
      unbreakableProp,
    ],
  },
  spring: {
    label: 'Spring',
    points: 2,
    defaults: { length: 1, frequency: 3, damping: 0.25, unbreakable: false },
    breakForce: 1200,
    limits: { length: [0.1, 30] },
    props: [
      { key: 'length', label: 'Rest length', kind: 'range', min: 0.1, max: 30, step: 0.05, unit: 'm' },
      { key: 'frequency', label: 'Stiffness', kind: 'range', min: 0.2, max: 20, step: 0.1, unit: 'Hz' },
      { key: 'damping', label: 'Damping', kind: 'range', min: 0, max: 1.5, step: 0.05 },
      unbreakableProp,
    ],
  },
};

export const PART_TYPE_IDS = Object.keys(PART_TYPES);
export const CONNECTOR_TYPE_IDS = Object.keys(CONNECTOR_TYPES);

/** Connectors whose rotor (part b) is driven. */
export function isMotorized(jointType) {
  return jointType === 'motor' || jointType === 'axle';
}

/**
 * Local-space outline of a part as polygon vertices (counter-clockwise),
 * or null for circles. Used by physics, rendering and hit testing.
 */
export function partLocalPolygon(part) {
  const def = PART_TYPES[part.type];
  if (!def) return null;
  if (def.shape === 'box') {
    const hw = part.w / 2, hh = part.h / 2;
    return [
      { x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh },
    ];
  }
  if (def.shape === 'wedge') {
    // Right triangle: right angle bottom-left (bottom-right when mirrored),
    // centered on its bounding box.
    const hw = part.w / 2, hh = part.h / 2;
    return part.flip
      ? [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }]
      : [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: -hw, y: hh }];
  }
  return null;
}

export function partShape(part) {
  return PART_TYPES[part.type]?.shape || 'box';
}

/** Approximate area in m² (used for mass display and shatter thresholds). */
export function partArea(part) {
  if (partShape(part) === 'circle') return Math.PI * part.r * part.r;
  if (partShape(part) === 'wedge') return (part.w * part.h) / 2;
  return part.w * part.h;
}

/** Bounding radius around the part's center. */
export function partRadius(part) {
  if (partShape(part) === 'circle') return part.r;
  return Math.hypot(part.w, part.h) / 2;
}

/**
 * Preferred snap points (local space) where connectors like to attach:
 * centers, and beam ends.
 */
export function partSnapPoints(part) {
  const pts = [{ x: 0, y: 0 }];
  if (part.type === 'beam') {
    const e = Math.max(0, part.w / 2 - part.h / 2);
    pts.push({ x: -e, y: 0 }, { x: e, y: 0 });
  } else if (partShape(part) === 'box' || partShape(part) === 'wedge') {
    const hw = part.w / 2, hh = part.h / 2;
    const inset = Math.min(0.12, hw * 0.4, hh * 0.4);
    pts.push(
      { x: -hw + inset, y: -hh + inset }, { x: hw - inset, y: -hh + inset },
      { x: -hw + inset, y: hh - inset }, { x: hw - inset, y: hh - inset },
    );
    if (partShape(part) === 'wedge') pts.splice(part.flip ? 3 : 4, 1);
  }
  return pts;
}
