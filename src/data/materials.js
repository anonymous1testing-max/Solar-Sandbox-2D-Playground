// Solar Sandbox 2D — material catalogue.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// density:     kg per square meter (2D)
// friction:    Coulomb friction coefficient
// restitution: bounciness 0..1
// strength:    multiplier applied to the break force of joints attached to the part
// shatter:     contact impulse (N·s per m² of part area, min 1 m² equivalent) that
//              shatters the part; 0 = never shatters
// colors are used by the procedural renderer.

export const MATERIALS = {
  wood: {
    label: 'Wood',
    density: 0.7,
    friction: 0.6,
    restitution: 0.15,
    strength: 1,
    shatter: 0,
    colors: { fill: '#c98d4b', edge: '#7a4f23', accent: '#a96f35' },
  },
  steel: {
    label: 'Steel',
    density: 2.4,
    friction: 0.45,
    restitution: 0.1,
    strength: 3,
    shatter: 0,
    colors: { fill: '#9aa7b4', edge: '#4c5864', accent: '#d7dee6' },
  },
  rubber: {
    label: 'Rubber',
    density: 1.1,
    friction: 1.2,
    restitution: 0.55,
    strength: 0.8,
    shatter: 0,
    colors: { fill: '#2d2f36', edge: '#0f1013', accent: '#4a4d57' },
  },
  foam: {
    label: 'Foam',
    density: 0.12,
    friction: 0.8,
    restitution: 0.3,
    strength: 0.35,
    shatter: 0,
    colors: { fill: '#f2cf4b', edge: '#b58d16', accent: '#fbe697' },
  },
  ice: {
    label: 'Ice',
    density: 0.9,
    friction: 0.02,
    restitution: 0.05,
    strength: 0.5,
    shatter: 6,
    colors: { fill: 'rgba(176,222,255,0.82)', edge: '#6fb6e8', accent: 'rgba(255,255,255,0.9)' },
  },
  glass: {
    label: 'Glass',
    density: 1.3,
    friction: 0.3,
    restitution: 0.2,
    strength: 0.4,
    shatter: 3.5,
    colors: { fill: 'rgba(196,240,236,0.38)', edge: '#8fd6cf', accent: 'rgba(255,255,255,0.95)' },
  },
};

export const MATERIAL_IDS = Object.keys(MATERIALS);

export function getMaterial(id) {
  return MATERIALS[id] || MATERIALS.wood;
}
