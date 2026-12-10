import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem } from '../../src/physics/system.js';
import { Model, spaceAlt, launchToSpace, frameToSpace, syncSpace, stepSpace, settleSpace, modelMax, CORE_MAX, MODEL_MAX, modelMeta } from '../../src/world/models.js';
import { stellarHeat, stellarFeed, StellarEvent } from '../../src/world/stellar.js';
import { ModelFx } from '../../src/world/damage.js';
import { ImpactFx } from '../../src/world/impacts.js';

test('the stellar core can be made as big as the Sun; other models stay small', () => {
  assert.equal(modelMax(modelMeta('core')), CORE_MAX);
  assert.ok(Math.abs(CORE_MAX - 1.3927e9) < 1e6); // the Sun's diameter
  assert.equal(modelMax(modelMeta('car')), MODEL_MAX);
});

test('space starts above the air on a world with an atmosphere, just above the ground on an airless one', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth'), moon = sys.get('moon');
  assert.ok(spaceAlt(e) >= 20e3 && spaceAlt(e) <= 150e3);
  assert.ok(spaceAlt(moon) <= 20e3 && spaceAlt(moon) >= 30);
  // A huge model only counts as in space once well clear of the ground.
  assert.equal(spaceAlt(moon, 1e6), 3e6);
});

test('a model handed from the turning surface frame to space keeps its true speed and place', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth');
  const m = new Model('satellite', e, 1234567, 400e3, 1);
  m.vs = 120; m.vy = 35;
  frameToSpace(m, sys);
  assert.ok(m.space && m.space.ref === e);
  const r = Math.hypot(m.space.x, m.space.y);
  assert.ok(Math.abs(r - (e.radius + 400e3)) < 1e-3);
  // Radial speed is kept; sideways speed gains the ground's own spin.
  const ux = m.space.x / r, uy = m.space.y / r;
  const vr = m.space.vx * ux + m.space.vy * uy;
  const vt = -m.space.vx * uy + m.space.vy * ux;
  assert.ok(Math.abs(vr - 35) < 1e-6);
  const w = sys.planarSpin(e);
  assert.ok(Math.abs(vt - (120 * r / e.radius + w * r)) < 1e-6);
  // And s, y read back where it was.
  const s0 = m.s;
  syncSpace(m, sys);
  assert.ok(Math.abs(m.s - s0) < 1e-3 && Math.abs(m.y - 400e3) < 1e-3);
});

test('a satellite placed in a circular orbit stays on it under real gravity', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth');
  const m = new Model('satellite', e, 0, 0, 1);
  const r0 = e.radius * 1.6;
  const v = sys.circularVelocity(e, e.x + r0, e.y);
  launchToSpace(m, e, r0, 0, v.vx - e.vx, v.vy - e.vy);
  const period = 2 * Math.PI * Math.sqrt(r0 ** 3 / e.gm);
  let t = 0, rMin = Infinity, rMax = 0;
  while (t < period) {
    const dt = 60;
    sys.advance(dt, 4000, (h) => stepSpace([m], sys, h));
    settleSpace([m], sys, sys.hierarchy());
    const r = Math.hypot(m.space.x, m.space.y);
    rMin = Math.min(rMin, r); rMax = Math.max(rMax, r);
    t += dt;
  }
  assert.ok(m.space.ref === e, 'still round the Earth');
  assert.ok(rMin > r0 * 0.99 && rMax < r0 * 1.01, `radius stayed ${rMin / r0}..${rMax / r0}`);
});

test('a model in space that sinks into a gas giant burns up', () => {
  const sys = SolarSystem.real();
  const j = sys.get('jupiter');
  const m = new Model('satellite', j, 0, 0, 1);
  launchToSpace(m, j, j.radius * 1.02, 0, -2000, 0);
  const ev = [];
  for (let i = 0; i < 200 && !m.dead; i++) sys.advance(10, 4000, (h) => stepSpace([m], sys, h, ev));
  assert.ok(m.dead);
  assert.equal(ev[0].burned, j);
});

test('a star bigger than a world heats it, and swallows it whole', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth');
  for (const b of sys.bodies) b._heatT = 0;
  // A star twice Earth's size sitting just off its surface: hot, not yet inside.
  stellarHeat(sys, e.x + e.radius * 2.5, e.y, e.radius * 2, 0.1, () => assert.fail('not inside yet'));
  assert.ok(e._heatT > 0.8, `heat ${e._heatT}`);
  // One that engulfs the world boils it away after a moment.
  const gone = [];
  for (let k = 0; k < 40 && !gone.length; k++) stellarHeat(sys, e.x, e.y, e.radius * 10, 0.1, (b) => gone.push(b));
  assert.deepEqual(gone, [e]);
  // A far-off small star does nothing.
  for (const b of sys.bodies) b._heatT = 0;
  stellarHeat(sys, e.x + 1e10, e.y, 1000, 0.1, () => assert.fail());
  assert.ok(!(e._heatT > 0));
});

test('bigger stellar cores swell more slowly', () => {
  const sys = SolarSystem.real();
  const e = sys.get('moon');
  const game = { sys, models: [], impactFx: new ImpactFx(), explorer: null, camera: null, emit() {} };
  game.modelFx = new ModelFx(game);
  const small = new StellarEvent(game.modelFx, new Model('core', e, 1000, 0, 1));
  const big = new StellarEvent(game.modelFx, new Model('core', e, 1000, 0, 5e5));
  assert.ok(big.expand > small.expand * 1.3, `${big.expand} vs ${small.expand}`);
  assert.ok(big.colEnd > small.colEnd);
  // A Sun-sized one swells for over two minutes.
  const sun = new StellarEvent(game.modelFx, new Model('core', e, 1000, 0, CORE_MAX / 2));
  assert.ok(sun.expand > 120 && sun.expand < 160, `${sun.expand}`);
});

function fxWorld() {
  const sys = SolarSystem.real();
  const toasts = [];
  const game = { sys, models: [], impactFx: new ImpactFx(), explorer: { home: null }, camera: null, scene: { textures: { forget() {} }, selected: null }, follow: null, hier: null,
    emit(t, d) { if (t === 'toast') toasts.push(d.text); },
    removeBody(b) { sys.remove(b); } };
  game.modelFx = new ModelFx(game);
  return { sys, game, toasts };
}

test('a stellar core bigger than a star slowly eats it; a smaller one leaves it alone', () => {
  const { sys, game, toasts } = fxWorld();
  const sun = sys.get('sun');
  const R0 = sun.radius, gm0 = sun.gm;
  // Smaller than the Sun, touching it: nothing.
  stellarFeed(game.modelFx, sun.x + R0 * 1.4, sun.y, R0 * 0.6, 1);
  assert.equal(sun.radius, R0);
  // Twice its size, overlapping: it loses mass and shrinks, a little at a time.
  stellarFeed(game.modelFx, sun.x + R0 * 1.5, sun.y, R0 * 2, 1);
  assert.ok(sun.gm < gm0 && sun.gm > gm0 * 0.7, 'slowly');
  assert.ok(sun.radius < R0);
  assert.ok(toasts.some((t) => /eating Sun/.test(t)));
  let k = 0;
  while (sys.bodies.includes(sun) && k++ < 2000) stellarFeed(game.modelFx, sun.x + R0 * 1.5, sun.y, R0 * 2, 0.1);
  assert.ok(!sys.bodies.includes(sun), 'eaten in the end');
  assert.ok(k * 0.1 > 15, `it took ${k * 0.1} s`);
  assert.ok(toasts.some((t) => /Sun was eaten/.test(t)));
});

test('a stellar core at least half a star\'s size ignites when it touches it, a small one vaporises', () => {
  const sys = SolarSystem.real();
  const sun = sys.get('sun');
  const big = new Model('core', sun, 0, 0, sun.radius * 1.2 / 2); // 1.2 R across: over half
  const small = new Model('core', sun, 0, 0, sun.radius * 0.2 / 2);
  launchToSpace(big, sun, sun.radius * 1.5, 0, -20000, 0);
  launchToSpace(small, sun, -sun.radius * 1.5, 0, 20000, 0);
  const ev = [];
  for (let i = 0; i < 400 && ev.length < 2; i++) sys.advance(100, 4000, (h) => stepSpace([big, small], sys, h, ev));
  const ign = ev.find((e) => e.ignite), burn = ev.find((e) => e.burned);
  assert.ok(ign && ign.m === big && ign.ignite === sun && !big.dead);
  assert.ok(burn && burn.m === small && small.dead);
});

test('a critical core born in space floats free under gravity, pulses and sheds shells', () => {
  const { sys, game } = fxWorld();
  const e = sys.get('earth');
  const m = new Model('core', e, 0, 0, 1000);
  const r0 = e.radius * 3, v = sys.circularVelocity(e, e.x + r0, e.y);
  launchToSpace(m, e, r0, 0, v.vx - e.vx, v.vy - e.vy);
  game.models.push(m);
  game.modelFx.starImpact(m);
  const st = game.modelFx.stars[0];
  assert.ok(st.anchor, 'a free point');
  const [X0, Y0] = st.centreWorld();
  assert.ok(Math.abs(Math.hypot(X0 - e.x, Y0 - e.y) - r0) < 1, 'where the core was');
  // It keeps orbiting the Earth (it falls under gravity, not in a straight line).
  for (let i = 0; i < 200; i++) { sys.advance(30); st.step(0.05); }
  const [X1, Y1] = st.centreWorld();
  assert.ok(Math.abs(Math.hypot(X1 - e.x, Y1 - e.y) / r0 - 1) < 0.02, `still round the Earth: ${Math.hypot(X1 - e.x, Y1 - e.y) / r0}`);
  let shed = 0;
  while (!st.done) { st.step(0.05); shed = Math.max(shed, st.shells.length); }
  assert.ok(shed > 0, 'shed its outer layers');
});
