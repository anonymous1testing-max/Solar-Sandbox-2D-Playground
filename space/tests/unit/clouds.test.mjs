import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem } from '../../src/physics/system.js';
import { CLOUD_LAYERS, cloudAt } from '../../src/render/clouds.js';

const coverOf = (id, li) => {
  const b = SolarSystem.real().get(id);
  const L = CLOUD_LAYERS[id][li];
  let n = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) if (cloudAt(b, L, li, (i / N) * Math.PI * 2, 2000).d > 0.05) n++;
  return n / N;
};

test('Earth has broken cumulus with clear gaps; Venus is overcast everywhere', () => {
  const earth = coverOf('earth', 0);
  assert.ok(earth > 0.2 && earth < 0.75, `Earth low cloud covers ${(earth * 100).toFixed(0)}%`);
  assert.equal(coverOf('venus', 0), 1);
});
