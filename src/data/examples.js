// Solar Sandbox 2D — original example contraptions, built in code.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { Contraption } from '../model/contraption.js';

function rover() {
  const c = new Contraption();
  const body = c.addPart('beam', 0, 1.05, { w: 3.2, h: 0.3, material: 'wood' });
  const cab = c.addPart('block', -0.3, 1.55, { w: 1.2, h: 0.7, material: 'glass' });
  const w1 = c.addPart('wheel', -1.2, 0.55, { r: 0.55 });
  const w2 = c.addPart('wheel', 1.2, 0.55, { r: 0.55 });
  c.addJoint('weld', body.id, cab.id, { x: -0.3, y: 1.2 });
  c.addJoint('motor', body.id, w1.id, { x: -1.2, y: 0.55 }, { speed: 10, torque: 60, idle: 'free' });
  c.addJoint('motor', body.id, w2.id, { x: 1.2, y: 0.55 }, { speed: 10, torque: 60, idle: 'free' });
  return c;
}

function buggy() {
  const c = new Contraption();
  const body = c.addPart('beam', 0, 1.3, { w: 3.6, h: 0.3, material: 'steel' });
  const seat = c.addPart('wedge', 0.9, 1.75, { w: 1, h: 0.6, material: 'wood', flip: true });
  const roll = c.addPart('beam', -0.4, 1.9, { w: 1.2, h: 0.15, material: 'steel', angle: Math.PI / 2 });
  const w1 = c.addPart('wheel', -1.35, 0.6, { r: 0.6 });
  const w2 = c.addPart('wheel', 1.35, 0.6, { r: 0.6 });
  c.addJoint('weld', body.id, seat.id, { x: 0.9, y: 1.5 });
  c.addJoint('weld', body.id, roll.id, { x: -0.4, y: 1.4 });
  c.addJoint('axle', body.id, w1.id, { x: -1.35, y: 0.6 }, { speed: 12, torque: 220, frequency: 3.5, damping: 0.5 });
  c.addJoint('axle', body.id, w2.id, { x: 1.35, y: 0.6 }, { speed: 12, torque: 220, frequency: 3.5, damping: 0.5 });
  return c;
}

/** Truss bridge for the "Mind the Gap" challenge. */
function trussBridge() {
  const c = new Contraption();
  const deckY = -0.15;
  // Deck planks from the left cliff edge to the right one.
  const xs = [-9, -4.5, 0, 4.5, 9];
  const deck = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const cx = (xs[i] + xs[i + 1]) / 2;
    deck.push(c.addPart('beam', cx, deckY, { w: 4.7, h: 0.3, material: 'wood' }));
  }
  for (let i = 0; i < deck.length - 1; i++) {
    c.addJoint('hinge', deck[i].id, deck[i + 1].id, { x: xs[i + 1], y: deckY });
  }
  c.addJoint('hinge', deck[0].id, null, { x: -8.75, y: deckY });
  c.addJoint('hinge', deck[deck.length - 1].id, null, { x: 8.75, y: deckY });
  // Lower chord + diagonals: a simple king-post truss under each half.
  const low = -3.2;
  const strut = (x1, y1, x2, y2) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    return c.addPart('beam', (x1 + x2) / 2, (y1 + y2) / 2, { w: len + 0.2, h: 0.22, material: 'wood', angle: Math.atan2(y2 - y1, x2 - x1) });
  };
  const sL = strut(-8.1, low, -4.5, deckY);
  const sR = strut(8.1, low, 4.5, deckY);
  const sML = strut(-4.5, deckY, 0, low + 1.4);
  const sMR = strut(4.5, deckY, 0, low + 1.4);
  c.addJoint('hinge', sL.id, null, { x: -8.1, y: low });
  c.addJoint('hinge', sR.id, null, { x: 8.1, y: low });
  c.addJoint('hinge', sL.id, deck[0].id, { x: -4.5, y: deckY });
  c.addJoint('hinge', sR.id, deck[3].id, { x: 4.5, y: deckY });
  c.addJoint('hinge', sML.id, deck[1].id, { x: -4.5, y: deckY });
  c.addJoint('hinge', sMR.id, deck[2].id, { x: 4.5, y: deckY });
  c.addJoint('hinge', sML.id, sMR.id, { x: 0, y: low + 1.4 });
  const post = c.addPart('beam', 0, (deckY + low + 1.4) / 2, { w: Math.abs(deckY - low - 1.4) + 0.2, h: 0.22, material: 'wood', angle: Math.PI / 2 });
  c.addJoint('hinge', post.id, deck[1].id, { x: 0, y: deckY });
  c.addJoint('hinge', post.id, sML.id, { x: 0, y: low + 1.4 });
  return c;
}

function hopper() {
  const c = new Contraption();
  const body = c.addPart('block', 0, 1.6, { w: 1.4, h: 0.9, material: 'steel' });
  const legL = c.addPart('beam', -0.9, 0.85, { w: 1.4, h: 0.12, material: 'steel', angle: -1.1 });
  const legR = c.addPart('beam', 0.9, 0.85, { w: 1.4, h: 0.12, material: 'steel', angle: 1.1 });
  const footL = c.addPart('block', -1.2, 0.2, { w: 0.6, h: 0.14, material: 'rubber' });
  const footR = c.addPart('block', 1.2, 0.2, { w: 0.6, h: 0.14, material: 'rubber' });
  const tL = c.addPart('thruster', -0.5, 0.85, { w: 0.4, h: 0.6, power: 9, channel: '1', angle: -0.12 });
  const tR = c.addPart('thruster', 0.5, 0.85, { w: 0.4, h: 0.6, power: 9, channel: '2', angle: 0.12 });
  const dome = c.addPart('ball', 0, 2.1, { r: 0.45, material: 'glass' });
  c.addJoint('weld', body.id, legL.id, { x: -0.6, y: 1.3 });
  c.addJoint('weld', body.id, legR.id, { x: 0.6, y: 1.3 });
  c.addJoint('weld', legL.id, footL.id, { x: -1.2, y: 0.25 });
  c.addJoint('weld', legR.id, footR.id, { x: 1.2, y: 0.25 });
  c.addJoint('weld', body.id, tL.id, { x: -0.5, y: 1.15 });
  c.addJoint('weld', body.id, tR.id, { x: 0.5, y: 1.15 });
  c.addJoint('weld', body.id, dome.id, { x: 0, y: 1.95 });
  return c;
}

function crane() {
  const c = new Contraption();
  const base = c.addPart('block', -4, 1, { w: 2, h: 2, material: 'steel', fixed: true });
  const mast = c.addPart('beam', -4, 4, { w: 4.4, h: 0.3, material: 'steel', angle: Math.PI / 2, fixed: true });
  const arm = c.addPart('beam', -1.5, 6, { w: 6, h: 0.25, material: 'steel' });
  c.addJoint('motor', mast.id, arm.id, { x: -4, y: 6 }, { speed: 1, torque: 2500, channel: '1' });
  const hook = c.addPart('block', 1, 3.5, { w: 0.7, h: 0.3, material: 'steel' });
  c.addJoint('rope', arm.id, hook.id, { x: 1.2, y: 6 }, { length: 2.4 }, { x: 1, y: 3.6 });
  const weight = c.addPart('ball', 1, 1.4, { r: 0.5, material: 'steel' });
  c.addJoint('rope', hook.id, weight.id, { x: 1, y: 3.4 }, { length: 1.6 }, { x: 1, y: 1.8 });
  c.addJoint('weld', base.id, mast.id, { x: -4, y: 2 });
  return c;
}

function chain() {
  const c = new Contraption();
  let prev = null;
  const n = 40;
  for (let i = 0; i < n; i++) {
    const link = c.addPart('beam', -10 + i * 0.5 + 0.25, 8, { w: 0.6, h: 0.12, material: i % 2 ? 'steel' : 'wood', selfCollide: true });
    if (prev) c.addJoint('hinge', prev.id, link.id, { x: -10 + i * 0.5, y: 8 }, { unbreakable: true });
    else c.addJoint('hinge', link.id, null, { x: -10, y: 8 }, { unbreakable: true });
    prev = link;
  }
  const ball = c.addPart('ball', 10.4, 8, { r: 0.6, material: 'steel', selfCollide: true });
  c.addJoint('hinge', prev.id, ball.id, { x: 10, y: 8 }, { unbreakable: true });
  // Glass targets to smash
  for (let i = 0; i < 5; i++) c.addPart('block', -2 + i * 1.1, 0.5, { w: 0.5, h: 1, material: 'glass', selfCollide: true });
  return c;
}

function walker() {
  const c = new Contraption();
  const body = c.addPart('beam', 0, 2.2, { w: 3, h: 0.3, material: 'wood' });
  const crank = c.addPart('beam', 0, 2.2, { w: 1.2, h: 0.2, material: 'steel', selfCollide: false });
  c.addJoint('motor', body.id, crank.id, { x: 0, y: 2.2 }, { speed: 3, torque: 400, channel: '1' });
  const legs = [];
  for (const side of [-1, 1]) {
    const x = side * 0.5;
    const leg = c.addPart('beam', x, 1.2, { w: 2.2, h: 0.18, material: 'wood', angle: Math.PI / 2 });
    const foot = c.addPart('block', x, 0.15, { w: 0.8, h: 0.2, material: 'rubber' });
    c.addJoint('hinge', crank.id, leg.id, { x: side * 0.5, y: 2.2 });
    c.addJoint('weld', leg.id, foot.id, { x, y: 0.2 });
    legs.push(leg);
  }
  const guideL = c.addPart('beam', -1.4, 1.6, { w: 1.4, h: 0.12, material: 'wood', angle: Math.PI / 2 });
  c.addJoint('weld', body.id, guideL.id, { x: -1.4, y: 2.2 });
  c.addJoint('spring', guideL.id, legs[0].id, { x: -1.4, y: 1 }, { frequency: 2, damping: 0.4 }, { x: -0.5, y: 1 });
  const guideR = c.addPart('beam', 1.4, 1.6, { w: 1.4, h: 0.12, material: 'wood', angle: Math.PI / 2 });
  c.addJoint('weld', body.id, guideR.id, { x: 1.4, y: 2.2 });
  c.addJoint('spring', guideR.id, legs[1].id, { x: 1.4, y: 1 }, { frequency: 2, damping: 0.4 }, { x: 0.5, y: 1 });
  return c;
}

export const EXAMPLES = [
  { id: 'rover', name: 'Scout Rover', environment: 'meadow', description: 'A simple two-motor car. Hold ▶ on Control 1.', build: rover },
  { id: 'buggy', name: 'Shock Buggy', environment: 'mars', description: 'Steel chassis on spring axles for rough dunes.', build: buggy },
  { id: 'bridge', name: 'Truss Bridge', environment: 'canyon', challenge: 'mind-the-gap', description: 'A hinged truss bridge that solves "Mind the Gap".', build: trussBridge },
  { id: 'hopper', name: 'Lunar Hopper', environment: 'moon', description: 'Two thrusters on Controls 1 and 2. Fire both to lift off.', build: hopper },
  { id: 'crane', name: 'Swing Crane', environment: 'workshop', description: 'A motorized boom with a rope-hung wrecking ball.', build: crane },
  { id: 'chain', name: 'Wrecking Chain', environment: 'workshop', description: 'A 40-link chain swings into glass blocks. A stability showcase.', build: chain },
  { id: 'walker', name: 'Crank Walker', environment: 'meadow', description: 'A crank drives two legs. A wobbly robot experiment.', build: walker },
];

export function getExample(id) {
  return EXAMPLES.find((e) => e.id === id) || null;
}
