// Every challenge must be solvable with the parts the player has. These tests
// build a known-good design for each challenge that is not already covered in
// challenges.test.mjs, so a physics or tuning change that makes a challenge
// impossible fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Contraption } from '../../src/model/contraption.js';
import { Simulation } from '../../src/physics/simulation.js';
import { GoalTracker } from '../../src/physics/goals.js';
import { getExample } from '../../src/data/examples.js';
import { getChallenge, checkRules } from '../../src/data/challenges.js';

/** Run a challenge at 30 fps with an optional per-frame input script. */
function attempt(c, id, seconds, script = () => {}) {
  const challenge = getChallenge(id);
  assert.deepEqual(checkRules(c, challenge), [], `${id}: design must pass the rule check`);
  const sim = new Simulation({ contraption: c, challenge });
  const goal = new GoalTracker(challenge);
  const dt = 1 / 30;
  for (let t = 0; t < seconds && goal.status === 'running'; t += dt) {
    script(sim, t);
    sim.run(dt);
    goal.update(sim, dt);
  }
  return { goal, sim };
}

test('Hill Climb: the example Shock Buggy reaches the summit', () => {
  const c = getExample('buggy').build();
  const { goal, sim } = attempt(c, 'hill-climb', 40, (s) => s.setInput('1', 1));
  assert.equal(goal.status, 'success', `ended at t=${sim.time.toFixed(1)}`);
});

test('Mars Express: a long, big-wheeled hauler delivers the sample', () => {
  // A 5.5 m chassis with a two-wall bed and 1.1 m wheels on shock axles.
  const c = new Contraption();
  const r = 1.1, L = 5.5, y = r + 0.35;
  const body = c.addPart('beam', 0, y, { w: L, h: 0.3, material: 'steel' });
  for (const wx of [-0.9, 0.9]) {
    const wall = c.addPart('beam', wx, y + 0.65, { w: 1, h: 0.15, angle: Math.PI / 2, material: 'wood' });
    c.addJoint('weld', body.id, wall.id, { x: wx, y: y + 0.15 });
  }
  const hx = L / 2 - r * 0.6;
  for (const wx of [-hx, hx]) {
    const w = c.addPart('wheel', wx, r * 0.95, { r });
    c.addJoint('axle', body.id, w.id, { x: wx, y: r * 0.95 }, { speed: 4, torque: 300, frequency: 3, damping: 0.6 });
  }
  // Wait for the sample to drop into the bed, then drive.
  const { goal, sim } = attempt(c, 'mars-express', 60, (s, t) => s.setInput('1', t > 3 ? 1 : 0));
  assert.equal(goal.status, 'success', `ended at t=${sim.time.toFixed(1)}`);
});

test('Mars Express: a reckless dune buggy at full throttle loses the sample', () => {
  // The stock buggy with a bed bolted on flips on the boulders.
  const c = getExample('buggy').build();
  const body = c.parts[0];
  c.removeParts([c.parts[1].id, c.parts[2].id]);
  const floor = c.addPart('beam', 0, 1.6, { w: 2.4, h: 0.2 });
  c.addJoint('weld', body.id, floor.id, { x: 0, y: 1.5 });
  for (const wx of [-1.1, 1.1]) {
    const wall = c.addPart('beam', wx, 2.3, { w: 1.2, h: 0.15, angle: Math.PI / 2 });
    c.addJoint('weld', floor.id, wall.id, { x: wx, y: 1.75 });
  }
  const { goal } = attempt(c, 'mars-express', 60, (s, t) => s.setInput('1', t > 2.5 ? 1 : 0));
  assert.notEqual(goal.status, 'success');
});

test('Crate Lift: a motorized arm pinned to the wall flings the crate onto the shelf', () => {
  const c = new Contraption();
  const pivot = { x: 1.2, y: 2.5 }, len = 4.5;
  const arm = c.addPart('beam', pivot.x - len / 2, pivot.y, { w: len, h: 0.25, material: 'steel' });
  c.addJoint('motor', arm.id, null, pivot, { speed: 3, torque: 4000, channel: 'always', reverse: true });
  const { goal, sim } = attempt(c, 'crate-lift', 15);
  assert.equal(goal.status, 'success', `ended at t=${sim.time.toFixed(1)}`);
});

test('Zero-G Dock: a thruster pusher bursts, then coasts the pod into the bay', () => {
  const c = new Contraption();
  const b = c.addPart('block', -16, 0, { w: 2, h: 2, material: 'steel' });
  for (const ty of [0.5, -0.5]) {
    const t = c.addPart('thruster', -17.4, ty, { angle: -Math.PI / 2, power: 300, channel: '1' });
    c.addJoint('weld', b.id, t.id, { x: -17, y: ty });
  }
  const { goal, sim } = attempt(c, 'zero-g-dock', 30, (s, t) => s.setInput('1', t < 2.5 ? 1 : 0));
  assert.equal(goal.status, 'success', `ended at t=${sim.time.toFixed(1)}`);
});
