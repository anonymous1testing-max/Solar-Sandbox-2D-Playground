import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem } from '../../src/physics/system.js';
import { surfaceOf } from '../../src/physics/explorer.js';
import { Model, stepModels } from '../../src/world/models.js';
import { ImpactFx, impactSize, fmtTnt, blastPush, TNT } from '../../src/world/impacts.js';

const SHORE = 2931265; // a beach on the Earth (m along the surface)

function dryLand(sys) {
  const e = sys.get('earth');
  const surf = surfaceOf(e);
  let S = SHORE + 300;
  while (surf.heightAt(S / e.radius) < 3) S += 10;
  return { e, surf, S, g: e.gm / e.radius ** 2 };
}

test('impact sums follow Globe Playground: E = ½mv² of an 800 kg/m³ ball, crater D = 1.25 D_tc', () => {
  const r = impactSize(10, 50, 9.81);
  const m = 800 * (4 / 3) * Math.PI * 5 ** 3;
  assert.ok(Math.abs(r.m / m - 1) < 1e-9);
  assert.ok(Math.abs(r.E / (0.5 * m * 2500) - 1) < 1e-9);
  const Dtc = 1.161 * Math.cbrt(800 / 2500) * 10 ** 0.78 * 50 ** 0.44 * 9.81 ** -0.22 * Math.cbrt(Math.sin((75 * Math.PI) / 180));
  assert.ok(Math.abs(r.Df / (1.25 * Dtc) - 1) < 1e-9);
  assert.ok(Math.abs(r.dep / (r.Df / 5) - 1) < 1e-9);
  // Lower gravity digs a wider crater for the same hit.
  assert.ok(impactSize(10, 50, 1.62).Df > r.Df);
  assert.equal(fmtTnt(33), '33 kg');
  assert.equal(fmtTnt(3400), '3.4 t');
});

test('a gentle landing only puffs dust; a hard one digs a crater into the ground', () => {
  const sys = SolarSystem.real();
  const { e, surf, S, g } = dryLand(sys);
  const fx = new ImpactFx();
  const y = surf.heightAt(S / e.radius);
  const soft = fx.hit({ body: e, surface: surf, s: S, y, v: 3, L: 1, g, name: 'Orb' });
  assert.equal(soft.kind, 'land');
  assert.ok(soft.E / TNT < 10);
  assert.ok(fx.p.length > 0 && fx.p.length <= 40, 'a small puff');
  assert.ok(!e.dents?.length, 'no crater');
  const hard = fx.hit({ body: e, surface: surf, s: S, y, v: 40, L: 15, g, name: 'House' });
  assert.equal(hard.kind, 'crater');
  assert.match(hard.msg, /House impact: .* TNT · crater/);
  assert.equal(e.dents.length, 1);
  const y2 = surf.heightAt(S / e.radius);
  assert.ok(y - y2 > hard.dep * 0.6, `the ground went down ${(y - y2).toFixed(2)} m`);
  // Depth is rim to floor (a raised rim just outside it).
  const floor = surf.dentsAt(S, e.dents), rim = surf.dentsAt(S + hard.Df / 2, e.dents);
  assert.ok(Math.abs((rim - floor) / hard.dep - 1) < 0.01, `rim to floor ${(rim - floor).toFixed(2)} m vs ${hard.dep.toFixed(2)} m`);
  assert.ok(rim > 0, 'a raised rim');
  // Dust and rocks fly, settle and go.
  for (let i = 0; i < 2000 && fx.busy; i++) fx.step(0.05, sys);
  assert.ok(!fx.p.length, 'the dust settles');
});

test('craters are saved with the world', () => {
  const sys = SolarSystem.real();
  const { e, surf, S, g } = dryLand(sys);
  new ImpactFx().hit({ body: e, surface: surf, s: S, y: surf.heightAt(S / e.radius), v: 60, L: 20, g, name: 'Rock' });
  const copy = SolarSystem.deserialize(JSON.parse(JSON.stringify(sys.serialize())));
  const e2 = copy.get('earth');
  assert.equal(e2.dents.length, 1);
  assert.ok(Math.abs(surfaceOf(e2).heightAt(S / e.radius) - surf.heightAt(S / e.radius)) < 1e-6);
});

test('a big blast cracks the ground and shoves things (harder close in)', () => {
  const sys = SolarSystem.real();
  const { e, surf, S, g } = dryLand(sys);
  const fx = new ImpactFx();
  const r = fx.hit({ body: e, surface: surf, s: S, y: surf.heightAt(S / e.radius), v: 300, L: 60, g, name: 'Core' });
  assert.ok(r.E >= 1e-4 * 4.184e15, 'big enough for a blast');
  assert.ok(fx.cracks.length >= 4 && fx.blasts.length === 1);
  assert.ok(r.shove);
  // Globe Playground flashes the screen only for more than 10 t of TNT.
  assert.equal(fx.flash, 0);
  fx.hit({ body: e, surface: surf, s: S + 5000, y: surf.heightAt((S + 5000) / e.radius), v: 1500, L: 60, g, name: 'Core' });
  assert.ok(fx.flash > 0);
  assert.equal(blastPush(0, r.Rc), 10);
  assert.ok(blastPush(r.Rc * 4, r.Rc) < blastPush(r.Rc * 2, r.Rc));
});

test('a thrown model bounces back 35 %, loses speed sliding and stands back up', () => {
  const sys = SolarSystem.real();
  const { e, surf, S } = dryLand(sys);
  const m = new Model('crystal', e, S, surf.heightAt(S / e.radius) + 20);
  m.vs = 6; m.angV = 3;
  const hits = [];
  let up = null;
  for (let i = 0; i < 600; i++) {
    sys.t += 0.02;
    const n = hits.length;
    stepModels([m], sys, 0.02, surfaceOf, hits);
    if (hits.length > n && up === null) up = { v: hits[n].v, after: m.vy };
  }
  assert.ok(hits.length >= 1, 'it hit the ground');
  assert.ok(Math.abs(up.after / up.v - 0.35) < 0.05, `bounced ${(up.after / up.v).toFixed(2)} of ${up.v.toFixed(1)} m/s`);
  assert.ok(m.grounded && Math.abs(m.vs) < 0.01, 'slid to a stop');
  assert.ok(Math.abs(m.ang) < 0.3, `upright (${m.ang.toFixed(2)} rad)`);
  // A parked model stays parked and makes no more hits.
  const k = hits.length;
  for (let i = 0; i < 200; i++) { sys.t += 0.02; stepModels([m], sys, 0.02, surfaceOf, hits); }
  assert.equal(hits.length, k);
});

test('under time warp a thrown model still flies, hits and bounces (it is not just set down)', () => {
  const sys = SolarSystem.real();
  const { e, surf, S } = dryLand(sys);
  const ref = new Model('boulder', e, S, surf.heightAt(S / e.radius) + 30);
  const fast = new Model('boulder', e, S, surf.heightAt(S / e.radius) + 30);
  ref.vs = fast.vs = 5; ref.vy = fast.vy = 4;
  const h1 = [], h2 = [];
  for (let i = 0; i < 500; i++) { sys.t += 0.02; stepModels([ref], sys, 0.02, surfaceOf, h1); }
  sys.t -= 10;
  for (let i = 0; i < 10; i++) { sys.t += 1; stepModels([fast], sys, 1, surfaceOf, h2); }
  assert.ok(h2.length >= 1, 'it hit the ground');
  assert.ok(Math.abs(h2[0].v - h1[0].v) < 0.5, `same impact speed (${h2[0].v.toFixed(1)} vs ${h1[0].v.toFixed(1)} m/s)`);
  assert.ok(Math.abs(fast.s - ref.s) < 1, `same landing spot (${(fast.s - ref.s).toFixed(2)} m apart)`);
  assert.ok(fast.grounded);
});
