import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Contraption } from '../../src/model/contraption.js';
import { Simulation } from '../../src/physics/simulation.js';
import { GoalTracker } from '../../src/physics/goals.js';
import { getExample } from '../../src/data/examples.js';
import { CHALLENGES, getChallenge, checkRules, contraptionCost, terrainFor } from '../../src/data/challenges.js';
import { ENVIRONMENTS } from '../../src/data/environments.js';
import { polygonArea } from '../../src/core/math.js';

function play(c, challenge, seconds = 30, input = {}) {
  const sim = new Simulation({ contraption: c, challenge });
  for (const [ch, v] of Object.entries(input)) sim.setInput(ch, v);
  const goal = new GoalTracker(challenge);
  const dt = 0.25;
  for (let t = 0; t < seconds && goal.status === 'running'; t += dt) {
    sim.run(dt);
    goal.update(sim, dt);
  }
  return { goal, sim };
}

test('every environment produces valid, non-degenerate terrain', () => {
  for (const env of Object.values(ENVIRONMENTS)) {
    const polys = env.terrain();
    assert.ok(polys.length > 0, env.id);
    for (const p of polys) {
      assert.ok(p.length >= 3);
      assert.ok(Math.abs(polygonArea(p)) > 0.1, `${env.id} polygon has area`);
      for (const v of p) assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y));
    }
  }
});

test('every challenge references a real environment and a sane goal', () => {
  const ids = new Set();
  for (const ch of CHALLENGES) {
    assert.ok(!ids.has(ch.id));
    ids.add(ch.id);
    assert.ok(ENVIRONMENTS[ch.environment], ch.id);
    assert.ok(ch.goal.zone.x1 > ch.goal.zone.x0 && ch.goal.zone.y1 > ch.goal.zone.y0);
    assert.ok(terrainFor(ch.environment, ch).length >= 1);
    for (const o of ch.objects || []) {
      assert.ok(['crate', 'ball', 'cart'].includes(o.type));
    }
  }
});

test('First Drive is solvable with the example rover', () => {
  const ch = getChallenge('first-drive');
  const c = getExample('rover').build();
  assert.deepEqual(checkRules(c, ch), []);
  const { goal } = play(c, ch, 30, { 1: 1 });
  assert.equal(goal.status, 'success');
});

test('Mind the Gap: the truss bridge succeeds, naive bridges fail', () => {
  const ch = getChallenge('mind-the-gap');
  const truss = getExample('bridge').build();
  assert.deepEqual(checkRules(truss, ch), []);
  assert.ok(contraptionCost(truss) <= ch.rules.budget);
  assert.equal(play(truss, ch, 25).goal.status, 'success');

  const naive = new Contraption();
  const xs = [-9, -4.5, 0, 4.5, 9];
  const planks = [];
  for (let i = 0; i < 4; i++) planks.push(naive.addPart('beam', (xs[i] + xs[i + 1]) / 2, -0.15, { w: 4.7, h: 0.3 }));
  for (let i = 0; i < 3; i++) naive.addJoint('hinge', planks[i].id, planks[i + 1].id, { x: xs[i + 1], y: -0.15 });
  naive.addJoint('hinge', planks[0].id, null, { x: -8.75, y: -0.15 });
  naive.addJoint('hinge', planks[3].id, null, { x: 8.75, y: -0.15 });
  assert.deepEqual(checkRules(naive, ch), []);
  assert.equal(play(naive, ch, 25).goal.status, 'failed');

  // Without a bridge the cart simply falls.
  assert.equal(play(new Contraption(), ch, 15).goal.status, 'failed');
});

test('Moon Hop is reachable with thrusters (scripted pilot)', () => {
  const ch = getChallenge('moon-hop');
  const c = getExample('hopper').build();
  const sim = new Simulation({ contraption: c, challenge: ch });
  const goal = new GoalTracker(ch);
  // Simple pilot: climb, drift right by favoring the left thruster, then descend gently.
  const dt = 1 / 30;
  for (let t = 0; t < 40 && goal.status === 'running'; t += dt) {
    const pos = sim.contraptionCenter();
    const body = [...sim.parts.values()][0].body;
    const v = body.getLinearVelocity();
    const ang = body.getAngle();
    const targetX = 31, targetY = pos.x > 23 ? 15 : 19;
    const wantVx = Math.max(-2, Math.min(2, (targetX - pos.x) * 0.4));
    const tilt = Math.max(-0.35, Math.min(0.35, -(wantVx - v.x) * 0.3));
    const lift = (targetY - pos.y) * 0.6 - v.y;
    const steer = (ang - tilt) * 3 + body.getAngularVelocity();
    const base = lift > 0 ? 1 : 0.3;
    sim.setInput('1', Math.max(0, Math.min(1, base + steer)) > 0.5 ? 1 : 0);
    sim.setInput('2', Math.max(0, Math.min(1, base - steer)) > 0.5 ? 1 : 0);
    sim.run(dt);
    goal.update(sim, dt);
  }
  assert.equal(goal.status, 'success', `ended at ${JSON.stringify(sim.contraptionCenter())}`);
});

test('rule checks catch build-zone, fixed, pins, part types and budget', () => {
  const gap = getChallenge('mind-the-gap');
  const c = new Contraption();
  const far = c.addPart('beam', 40, 0, { w: 2 });
  const fixed = c.addPart('beam', 0, 0, { w: 2, fixed: true });
  const wheel = c.addPart('wheel', 0, 1);
  c.addJoint('hinge', fixed.id, null, { x: 0, y: 0 }); // mid-air pin over the canyon
  const msgs = checkRules(c, gap);
  assert.ok(msgs.some((m) => m.partId === far.id && /build zone/.test(m.message)));
  assert.ok(msgs.some((m) => m.partId === fixed.id && /Fixed/.test(m.message)));
  assert.ok(msgs.some((m) => m.partId === wheel.id && /not allowed/.test(m.message)));
  assert.ok(msgs.some((m) => /solid ground/.test(m.message)));

  const pricey = new Contraption();
  for (let i = 0; i < 6; i++) pricey.addPart('block', -5 + i * 2, -6, { w: 1.9, h: 3, material: 'steel' });
  assert.ok(checkRules(pricey, gap).some((m) => /Over budget/.test(m.message)));

  const drive = getChallenge('first-drive');
  const pinned = new Contraption();
  const b = pinned.addPart('beam', 0, 1);
  pinned.addJoint('hinge', b.id, null, { x: 0, y: 1 });
  assert.ok(checkRules(pinned, drive).some((m) => /not allowed/.test(m.message)));
  assert.ok(checkRules(new Contraption(), drive).some((m) => /Build something/.test(m.message)));
});

test('goal tracker requires holding inside the zone', () => {
  const ch = { goal: { type: 'reach', subject: 'contraption', zone: { x0: -1, y0: -1, x1: 1, y1: 3 }, hold: 1 } };
  const c = new Contraption();
  c.addPart('block', 0, 0.5);
  const sim = new Simulation({ contraption: c });
  const g = new GoalTracker(ch);
  g.update(sim, 0.5);
  assert.equal(g.status, 'running');
  assert.ok(g.progress() > 0.4 && g.progress() < 0.6);
  g.update(sim, 0.6);
  assert.equal(g.status, 'success');
});
