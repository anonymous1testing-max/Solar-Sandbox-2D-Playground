import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem } from '../../src/physics/system.js';
import { surfaceOf } from '../../src/physics/explorer.js';
import { featuresIn, groundMaterial } from '../../src/world/features.js';

const sys = SolarSystem.real();
const list = (id, phi0, phi1, sc) => {
  const s = surfaceOf(sys.get(id));
  return featuresIn(s, phi0, phi1, sc, (p) => s.heightAt(p), (h) => s.color(h, 0, 0.5));
};
const key = (f) => `${f.kind}@${f.phi.toFixed(9)}:${f.size.toFixed(4)}`;

test('surface features stay put however the view is framed', () => {
  const R = sys.get('mars').radius;
  const a = list('mars', 1, 1 + 40 / R, 40).map(key);
  const b = list('mars', 1 - 15 / R, 1 + 25 / R, 40).map(key);
  const shared = a.filter((k) => b.includes(k));
  // Everything in the overlap (25 m of the 40 m) appears in both, identically.
  const inOverlap = a.filter((k) => +k.split('@')[1].split(':')[0] <= 1 + 25 / R);
  assert.ok(inOverlap.length > 10);
  assert.deepEqual(shared.sort(), inOverlap.sort());
});

test('surface features wrap seamlessly all the way round', () => {
  const s = surfaceOf(sys.get('moon'));
  const TAU = 2 * Math.PI;
  const near0 = list('moon', 0, 30 / s.R, 40).map((f) => f.kind + f.size.toFixed(4));
  const nearTau = list('moon', TAU, TAU + 30 / s.R, 40).map((f) => f.kind + f.size.toFixed(4));
  assert.deepEqual(near0, nearTau);
});

test('each world has its own ground: forests on Earth only, rocky Mars, bare Moon', () => {
  const count = (id, sc, span) => {
    const R = sys.get(id).radius;
    const c = {};
    for (let k = 0; k < 40; k++) for (const f of list(id, k * 0.15, k * 0.15 + span / R, sc)) c[f.kind] = (c[f.kind] || 0) + 1;
    return c;
  };
  const earth = count('earth', 0.5, 400), mars = count('mars', 8, 60), moon = count('moon', 8, 60);
  assert.ok(earth.tree > 5, `Earth trees ${earth.tree}`);
  assert.ok(!mars.tree && !moon.tree && !mars.grass && !moon.grass);
  assert.ok(mars.rock > moon.rock * 1.1, `Mars rockier than the Moon ${mars.rock} vs ${moon.rock}`);
  const e = surfaceOf(sys.get('earth'));
  assert.equal(groundMaterial(e, -100, [0, 0, 0]).kind, 'seabed');
  assert.equal(groundMaterial(e, 10, [0, 0, 0]).kind, 'beach');
  assert.equal(groundMaterial(e, 500, [0, 0, 0]).kind, 'meadow');
  assert.equal(groundMaterial(e, 3500, [0, 0, 0]).kind, 'snow');
  assert.equal(groundMaterial(surfaceOf(sys.get('titan')), 0, [0, 0, 0]).kind, 'titan');
});

test('detail only appears when it is big enough to see', () => {
  const R = sys.get('mars').radius;
  const far = list('mars', 1, 1 + 5000 / R, 0.05);
  assert.equal(far.length, 0);
  const mid = list('mars', 1, 1 + 600 / R, 0.6);
  assert.ok(mid.every((f) => f.kind === 'boulder'));
  const close = list('mars', 1, 1 + 10 / R, 40);
  assert.ok(close.some((f) => f.kind === 'pebble') && close.length < 200);
});
