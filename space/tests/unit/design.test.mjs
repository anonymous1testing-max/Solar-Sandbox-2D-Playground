import test from 'node:test';
import assert from 'node:assert/strict';
import { designFromTemplate, designFromBody, designFromReal, specFromDesign, templateById, realById } from '../../src/data/design.js';
import { airPressure } from '../../src/world/terrain.js';

const H = (b) => (8.314 * 250) / (0.029 * (b.gm / b.radius ** 2));

test('editing a made-up world rebuilds its air for the new gravity', () => {
  const d = designFromTemplate(templateById('super'));
  d.mass /= 30; // placed light: tall, puffy air
  const body = { ...specFromDesign(d), custom: true };
  assert.ok(body.atmo.H > 5e4, `light world has tall air (${body.atmo.H})`);
  // Altered back to 5 Earths: the air must hug the ground again.
  const e = designFromBody(body);
  e.mass *= 30;
  const s = specFromDesign(e);
  const want = H({ gm: s.gm, radius: s.radius });
  assert.ok(Math.abs(s.atmo.H / want - 1) < 1e-6, `H ${s.atmo.H} vs ${want}`);
  // So at 370 km up there is next to no air (it was ~0.5 bar in the bug).
  assert.ok(airPressure(s, 370e3) < 1e-6, `p(370 km) = ${airPressure(s, 370e3)}`);
});

test('a copy of a real world keeps its air, squeezed if made heavier', () => {
  const venus = realById('venus');
  const d = designFromReal(venus);
  assert.equal(specFromDesign(d).atmo.H, venus.atmo.H);
  d.mass *= 2;
  assert.ok(Math.abs(specFromDesign(d).atmo.H - venus.atmo.H / 2) < 1e-6 * venus.atmo.H);
});
