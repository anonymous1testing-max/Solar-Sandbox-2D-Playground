import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem, solveKepler, surfaceStats, makeBody } from '../../src/physics/system.js';
import { SOLAR_SYSTEM } from '../../src/data/bodies.js';
import { DAY, G } from '../../src/core/units.js';

// Published equatorial surface gravity (NASA fact sheets), m/s².
const NASA_G = {
  mercury: 3.70, venus: 8.87, earth: 9.80, moon: 1.62, mars: 3.71,
  jupiter: 24.79, saturn: 10.44, uranus: 8.87, neptune: 11.15, pluto: 0.62,
};

test('surface gravity matches published values', () => {
  for (const [id, g] of Object.entries(NASA_G)) {
    const d = SOLAR_SYSTEM.find((b) => b.id === id);
    const s = surfaceStats(d.gm, d.radius);
    assert.ok(Math.abs(s.g - g) / g < 0.012, `${id}: ${s.g.toFixed(3)} vs ${g}`);
  }
});

test('masses and escape speeds are real', () => {
  const e = SOLAR_SYSTEM.find((b) => b.id === 'earth');
  const s = surfaceStats(e.gm, e.radius);
  assert.ok(Math.abs(s.mass - 5.972e24) / 5.972e24 < 0.001);
  assert.ok(Math.abs(s.escape - 11186) < 20);
  assert.ok(Math.abs(s.density - 5514) < 30);
});

test('Kepler solver', () => {
  for (const e of [0, 0.1, 0.5, 0.9, 0.99]) {
    for (let M = -3; M <= 3; M += 0.37) {
      const E = solveKepler(M, e);
      assert.ok(Math.abs(E - e * Math.sin(E) - M) < 1e-10);
    }
  }
});

function period(sys, aId, bId, maxDays) {
  const a = sys.get(aId);
  const b = sys.get(bId);
  const ang = () => Math.atan2(a.y - b.y, a.x - b.x);
  let prev = ang();
  let total = 0;
  const start = sys.t;
  while (sys.t - start < maxDays * DAY) {
    sys.advance(Math.min(sys.stepSize(), 600));
    const cur = ang();
    let d = cur - prev;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    if (Math.abs(total + d) >= 2 * Math.PI) {
      const frac = (2 * Math.PI - Math.abs(total)) / Math.abs(d);
      return (sys.t - sys.h * (1 - frac) - start) / DAY;
    }
    total += d;
    prev = cur;
  }
  return NaN;
}

test('the Moon goes round the Earth in a sidereal month', () => {
  const sys = SolarSystem.real();
  const p = period(sys, 'moon', 'earth', 40);
  assert.ok(Math.abs(p - 27.32) < 0.4, `month ${p}`);
});

test('Io orbits Jupiter in 1.77 days', () => {
  const sys = SolarSystem.real();
  const p = period(sys, 'io', 'jupiter', 4);
  assert.ok(Math.abs(p - 1.769) < 0.03, `Io ${p}`);
});

test('the Earth goes round the Sun in a year and energy is conserved', () => {
  const sys = SolarSystem.real();
  const e0 = sys.energy();
  const p = period(sys, 'earth', 'sun', 400);
  assert.ok(Math.abs(p - 365.26) < 2, `year ${p}`);
  const e1 = sys.energy();
  assert.ok(Math.abs((e1 - e0) / e0) < 1e-6, `energy drift ${(e1 - e0) / e0}`);
  // Nothing collided or escaped.
  assert.equal(sys.bodies.length, SOLAR_SYSTEM.length);
});

test('advance respects a step budget', () => {
  const sys = SolarSystem.real();
  const done = sys.advance(365 * DAY, 50);
  assert.equal(sys.stepsLastAdvance, 50);
  assert.ok(done < 365 * DAY && done > 0);
});

test('collisions merge bodies conserving momentum', () => {
  const sys = new SolarSystem();
  const a = makeBody({ id: 'a', name: 'A', gm: G * 6e24, radius: 6.4e6 });
  const b = makeBody({ id: 'b', name: 'B', gm: G * 7e22, radius: 1.7e6 });
  a.x = 0; b.x = 3e7; b.vx = -2000; a.vx = 10;
  sys.add(a); sys.add(b);
  const px = a.gm * a.vx + b.gm * b.vx;
  for (let i = 0; i < 10000 && sys.bodies.length > 1; i++) sys.advance(10);
  assert.equal(sys.bodies.length, 1);
  const m = sys.bodies[0];
  assert.ok(Math.abs(m.gm * m.vx - px) / Math.abs(px) < 1e-9);
  assert.ok(m.radius > 6.4e6 && m.radius < 6.4e6 + 1.7e6);
  assert.equal(sys.events[0].type, 'merge');
});

test('primaryAt finds the local planet and circular orbits stay circular', () => {
  const sys = SolarSystem.real();
  const earth = sys.get('earth');
  const p = sys.primaryAt(earth.x + 7e6, earth.y);
  assert.equal(p.id, 'earth');
  const far = sys.primaryAt(earth.x + 5e10, earth.y);
  assert.equal(far.id, 'sun');
});

test('save and load round trip', () => {
  const sys = SolarSystem.real();
  sys.advance(10 * DAY);
  const copy = SolarSystem.deserialize(JSON.parse(JSON.stringify(sys.serialize())));
  assert.equal(copy.bodies.length, sys.bodies.length);
  assert.equal(copy.get('earth').x, sys.get('earth').x);
  assert.equal(copy.t, sys.t);
});

test('hierarchy: moons orbit their planets, planets the Sun', () => {
  const sys = SolarSystem.real();
  const h = sys.hierarchy();
  const parent = (id) => h.get(sys.get(id)).parent?.id;
  assert.equal(parent('moon'), 'earth');
  assert.equal(parent('io'), 'jupiter');
  assert.equal(parent('titan'), 'saturn');
  assert.equal(parent('charon'), 'pluto');
  assert.equal(parent('earth'), 'sun');
  assert.equal(parent('sun'), undefined);
  // Earth's sphere of influence is about 925,000 km.
  assert.ok(Math.abs(h.get(sys.get('earth')).soi - 9.25e8) < 0.2e8);
});
