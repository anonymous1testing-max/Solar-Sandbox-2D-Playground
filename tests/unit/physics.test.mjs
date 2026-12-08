import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Contraption } from '../../src/model/contraption.js';
import { Simulation } from '../../src/physics/simulation.js';
import { GoalTracker } from '../../src/physics/goals.js';
import { EXAMPLES, getExample } from '../../src/data/examples.js';
import { getChallenge } from '../../src/data/challenges.js';

function car(env = 'meadow') {
  const c = getExample('rover').build();
  return new Simulation({ contraption: c, environment: env });
}

function bodyCount(sim) {
  return new Set([...sim.parts.values()].map((r) => r.body)).size;
}

test('motors drive a car forward, backward, and hold when idle', () => {
  let sim = car();
  sim.setInput('1', 1);
  sim.run(4);
  const fwd = sim.contraptionCenter();
  assert.ok(fwd.x > 6, `forward drive should move right, got ${fwd.x}`);

  sim = car();
  sim.setInput('1', -1);
  sim.run(4);
  assert.ok(sim.contraptionCenter().x < -6, 'reverse drive should move left');

  sim = car();
  sim.run(3);
  assert.ok(Math.abs(sim.contraptionCenter().x) < 0.5, 'idle car stays put');
  assert.ok(sim.isFinite());
});

test('rigid bolts merge parts into one compound body; hinges do not', () => {
  const c = new Contraption();
  const a = c.addPart('beam', 0, 2, { w: 2 });
  const b = c.addPart('beam', 1.5, 2, { w: 2 });
  const d = c.addPart('beam', 3, 2, { w: 2 });
  c.addJoint('weld', a.id, b.id, { x: 0.8, y: 2 });
  c.addJoint('hinge', b.id, d.id, { x: 2.3, y: 2 });
  const sim = new Simulation({ contraption: c });
  assert.equal(bodyCount(sim), 2);
  assert.equal(sim.parts.get(a.id).body, sim.parts.get(b.id).body);
  assert.notEqual(sim.parts.get(b.id).body, sim.parts.get(d.id).body);
  // merged parts keep their relative placement
  sim.run(1);
  const pa = sim.partPose(a.id), pb = sim.partPose(b.id);
  assert.ok(Math.abs(Math.hypot(pb.x - pa.x, pb.y - pa.y) - 1.5) < 1e-6);
});

test('a hinge pinned to the background lets a beam swing like a pendulum', () => {
  const c = new Contraption();
  const arm = c.addPart('beam', 1, 5, { w: 2 });
  c.addJoint('hinge', arm.id, null, { x: 0, y: 5 });
  const sim = new Simulation({ contraption: c });
  sim.run(0.6);
  const pose = sim.partPose(arm.id);
  assert.ok(pose.y < 4.6, 'arm swung down');
  assert.ok(Math.abs(Math.hypot(pose.x, pose.y - 5) - 1) < 0.02, 'pivot distance preserved');
});

test('ropes limit distance; springs settle near rest length', () => {
  const c = new Contraption();
  const weight = c.addPart('ball', 0, 6, { r: 0.3 });
  c.addJoint('rope', null, weight.id, { x: 0, y: 10 }, {}, { x: 0, y: 6 });
  const bob = c.addPart('block', 5, 6, { w: 0.5, h: 0.5 });
  c.addJoint('spring', null, bob.id, { x: 5, y: 10 }, { frequency: 3, damping: 0.8 }, { x: 5, y: 6 });
  const sim = new Simulation({ contraption: c, environment: 'meadow' });
  sim.run(5);
  const w = sim.partPose(weight.id);
  assert.ok(10 - w.y <= 4.02, `rope stretched to ${10 - w.y}`);
  assert.ok(10 - w.y > 3.9);
  const s = sim.partPose(bob.id);
  const stretch = 10 - s.y - 4;
  assert.ok(stretch > 0 && stretch < 0.2, `spring stretch ${stretch}`);
  assert.ok(sim.kineticEnergy() < 0.05, 'spring oscillation is damped');
});

test('shock axles compress under load and wheels still turn', () => {
  const sim = new Simulation({ contraption: getExample('buggy').build(), environment: 'meadow' });
  sim.run(2);
  const ax = [...sim.joints.values()].filter((r) => r.def.type === 'axle');
  assert.equal(ax.length, 2);
  for (const r of ax) assert.ok(Math.abs(r.joint.getJointTranslation()) > 0.005, 'suspension compressed');
  sim.setInput('1', 1);
  sim.run(3);
  assert.ok(sim.contraptionCenter().x > 5);
});

test('overloaded connectors break; unbreakable ones and the global switch prevent it', () => {
  const make = (props = {}, settings = {}) => {
    const c = new Contraption();
    const hook = c.addPart('beam', 0, 5, { w: 0.6, h: 0.1, material: 'foam' });
    c.addJoint('hinge', hook.id, null, { x: 0, y: 5 }, props);
    const load = c.addPart('block', 0, 3.5, { w: 3, h: 2, material: 'steel' }); // ~14 kg... x10 steel
    c.addJoint('rope', hook.id, load.id, { x: 0.2, y: 5 }, {}, { x: 0, y: 4.5 });
    return new Simulation({ contraption: c, settings: { breakMultiplier: 0.05, ...settings } });
  };
  let sim = make();
  sim.run(1);
  const breaks = sim.drainEvents().filter((e) => e.type === 'break');
  assert.ok(breaks.length >= 1, 'weak foam hinge breaks under a steel block');

  sim = make({ unbreakable: true });
  sim.run(1);
  assert.equal([...sim.joints.values()].filter((r) => r.def.type === 'hinge' && r.broken).length, 0);

  sim = make({}, { breakable: false });
  sim.run(1);
  assert.equal(sim.drainEvents().filter((e) => e.type === 'break').length, 0);
});

test('glass shatters on a hard landing, steel does not', () => {
  const c = new Contraption();
  const glass = c.addPart('block', 0, 8, { w: 1, h: 1, material: 'glass' });
  const steel = c.addPart('block', 3, 8, { w: 1, h: 1, material: 'steel' });
  const sim = new Simulation({ contraption: c });
  sim.run(2);
  const ev = sim.drainEvents();
  assert.ok(ev.some((e) => e.type === 'shatter' && e.partId === glass.id));
  assert.equal(sim.partPose(glass.id), null);
  assert.ok(sim.partPose(steel.id));
  assert.ok(sim.debris.length > 0, 'debris spawned');
  sim.run(8);
  assert.equal(sim.debris.length, 0, 'debris cleaned up');
});

test('glass resting gently does not shatter', () => {
  const c = new Contraption();
  const glass = c.addPart('block', 0, 0.52, { w: 1, h: 1, material: 'glass' });
  const sim = new Simulation({ contraption: c });
  sim.run(3);
  assert.ok(sim.partPose(glass.id), 'still intact');
});

test('thrusters lift the lunar hopper; it falls when they stop', () => {
  const sim = new Simulation({ contraption: getExample('hopper').build(), environment: 'moon' });
  const y0 = sim.contraptionCenter().y;
  sim.setInput('1', 1);
  sim.setInput('2', 1);
  sim.run(3);
  const y1 = sim.contraptionCenter().y;
  assert.ok(y1 > y0 + 2, `hopper should climb (from ${y0} to ${y1})`);
  assert.ok(sim.thrustActivity() === 2);
  sim.setInput('1', 0);
  sim.setInput('2', 0);
  sim.run(6);
  assert.ok(sim.contraptionCenter().y < y1);
});

test('fixed parts are static and self-collision is opt-in', () => {
  const c = new Contraption();
  const shelf = c.addPart('beam', 0, 3, { w: 4, fixed: true });
  // Overlapping non-self-colliding parts pass through each other without exploding.
  c.addPart('block', 10, 1, { w: 1, h: 1 });
  c.addPart('block', 10.3, 1, { w: 1, h: 1 });
  const s1 = c.addPart('block', 20, 1, { w: 1, h: 1, selfCollide: true });
  const s2 = c.addPart('block', 20.3, 1, { w: 1, h: 1, selfCollide: true });
  const sim = new Simulation({ contraption: c });
  sim.run(2);
  const p = sim.partPose(shelf.id);
  assert.equal(p.y, 3);
  const a = sim.partPose(s1.id), b = sim.partPose(s2.id);
  assert.ok(Math.abs(b.x - a.x) > 0.9, 'self-colliding parts pushed apart');
});

test('grab tool drags a part around during a test', () => {
  const c = new Contraption();
  const box = c.addPart('block', 0, 0.5, { w: 1, h: 1 });
  const sim = new Simulation({ contraption: c });
  assert.ok(sim.grab(0, 0.5));
  sim.drag(0, 4);
  sim.run(2);
  assert.ok(sim.partPose(box.id).y > 3);
  sim.release();
  assert.equal(sim.grabJoint, null);
  assert.equal(sim.grab(50, 50), false);
});

test('stability: a 40-link chain and wrecking ball stay finite and settle', () => {
  const sim = new Simulation({ contraption: getExample('chain').build(), environment: 'workshop' });
  for (let i = 0; i < 20; i++) {
    sim.run(1);
    assert.ok(sim.isFinite(), `finite at ${i}s`);
  }
  assert.ok(sim.kineticEnergy() < 50, `energy bounded: ${sim.kineticEnergy()}`);
  const events = sim.drainEvents();
  assert.ok(events.some((e) => e.type === 'shatter'), 'chain smashes some glass');
});

test('stability + performance: 300 loose parts and 100 hinged parts', () => {
  const c = new Contraption();
  for (let i = 0; i < 300; i++) {
    c.addPart(i % 3 ? 'block' : 'ball', -15 + (i % 30), 1 + Math.floor(i / 30) * 1.1, { w: 0.8, h: 0.8, r: 0.4, selfCollide: true });
  }
  let prev = null;
  for (let i = 0; i < 100; i++) {
    const p = c.addPart('beam', -25 + i * 0.5, 30, { w: 0.6, h: 0.1 });
    if (prev) c.addJoint('hinge', prev.id, p.id, { x: -25.25 + i * 0.5, y: 30 }, { unbreakable: true });
    else c.addJoint('hinge', p.id, null, { x: -25.25, y: 30 }, { unbreakable: true });
    prev = p;
  }
  const sim = new Simulation({ contraption: c, environment: 'workshop' });
  const t0 = performance.now();
  sim.run(5);
  const ms = (performance.now() - t0) / (5 * 120);
  assert.ok(sim.isFinite());
  assert.ok(ms < 8, `step time ${ms.toFixed(2)} ms is too slow`);
});

test('every example builds and runs without NaNs', () => {
  for (const ex of EXAMPLES) {
    const c = ex.build();
    assert.deepEqual(c.validate(), [], ex.id);
    const sim = new Simulation({ contraption: c, environment: ex.environment, challenge: ex.challenge ? getChallenge(ex.challenge) : null });
    sim.setInput('1', 1);
    sim.run(3);
    assert.ok(sim.isFinite(), ex.id);
  }
});

test('used channels are reported for the control pad', () => {
  const sim = new Simulation({ contraption: getExample('hopper').build(), environment: 'moon' });
  assert.deepEqual(sim.usedChannels(), [
    { channel: '1', kinds: ['thruster'] },
    { channel: '2', kinds: ['thruster'] },
  ]);
});

test('endless worlds: ground streams in seamlessly and old chunks are dropped', async () => {
  const { getEnvironment } = await import('../../src/data/environments.js');
  for (const id of ['sketchbook', 'meadow']) {
    const env = getEnvironment(id);
    assert.ok(env.endless, `${id} is endless`);
    for (const dir of [1, -1]) {
      const sim = new Simulation({ contraption: getExample('rover').build(), environment: id });
      sim.setInput('1', dir);
      let minClear = Infinity, maxClear = -Infinity;
      for (let t = 0; t < 90; t += 0.5) {
        sim.run(0.5);
        const c = sim.contraptionCenter();
        const clear = c.y - env.groundAt(c.x);
        minClear = Math.min(minClear, clear);
        maxClear = Math.max(maxClear, clear);
      }
      const c = sim.contraptionCenter();
      assert.ok(dir * c.x > 400, `${id}: drove far (${c.x.toFixed(0)} m), past where the old edge walls were`);
      // Never sinks into the ground at chunk joins. On the Sketchbook (no ramps)
      // the riding height also stays steady: no snagging or hopping at joins.
      assert.ok(minClear > 0.6, `${id}: min clearance ${minClear.toFixed(2)}`);
      if (id === 'sketchbook') assert.ok(maxClear < 1.6, `${id}: max clearance ${maxClear.toFixed(2)}`);
      assert.ok(sim.chunks.size <= 14, `${id}: old chunks dropped (${sim.chunks.size} kept)`);
      sim.destroy();
    }
  }
});
