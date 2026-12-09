import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem } from '../../src/physics/system.js';
import { habitableZone, worldTemp, luminosity } from '../../src/world/habitable.js';

const AU = 1.495978707e11;

test('the Sun\'s habitable zone runs from about 0.95 to 1.68 AU (Kopparapu 2013)', () => {
  const sun = SolarSystem.real().get('sun');
  assert.ok(Math.abs(luminosity(sun) - 1) < 0.01);
  const hz = habitableZone(sun);
  assert.ok(Math.abs(hz.inner / AU - 0.95) < 0.03, `inner ${hz.inner / AU}`);
  assert.ok(Math.abs(hz.outer / AU - 1.68) < 0.04, `outer ${hz.outer / AU}`);
});

test('a red dwarf\'s habitable zone is far closer in', () => {
  const rd = { radius: 2.1e8, temp: { day: 3200 }, x: 0, y: 0 };
  const hz = habitableZone(rd);
  assert.ok(hz.outer < 0.25 * AU && hz.inner > 0.03 * AU, `${hz.inner / AU} – ${hz.outer / AU} AU`);
});

test('temperature follows the distance and the air: Earth mild, Venus\'s orbit hot, Mars\'s cold', () => {
  const sys = SolarSystem.real();
  const sun = sys.get('sun');
  const at = (d, bar) => worldTemp([sun], sun.x + d * AU, sun.y, bar);
  const e = at(1, 1);
  assert.ok(e.mean > 275 && e.mean < 295 && e.zone === 'habitable', JSON.stringify(e));
  assert.equal(at(0.72, 1).zone, 'hot');
  const m = at(1.52, 0.006);
  assert.ok(m.mean < 240 && m.zone === 'habitable', JSON.stringify(m));
  assert.equal(at(2.5, 1).zone, 'cold');
  assert.ok(at(1, 90).mean > at(1, 1).mean + 100, 'a thick atmosphere warms it');
});
