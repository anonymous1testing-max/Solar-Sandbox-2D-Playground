import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem, makeBody } from '../../src/physics/system.js';
import { surfaceOf } from '../../src/physics/explorer.js';
import { Model, stepModels } from '../../src/world/models.js';
import { ImpactFx, impactSize } from '../../src/world/impacts.js';
import { ModelFx } from '../../src/world/damage.js';
import { Meteors } from '../../src/world/meteors.js';

const SHORE = 2931265;

function world(bodyId = 'earth') {
  const sys = SolarSystem.real();
  const e = sys.get(bodyId);
  const surf = surfaceOf(e);
  let S = bodyId === 'earth' ? SHORE + 300 : 1000;
  while (surf.sea && surf.heightAt(S / e.radius) < 3) S += 10;
  const toasts = [];
  const game = { sys, models: [], impactFx: new ImpactFx(), explorer: null, emit(t, d) { if (t === 'toast') toasts.push(d.text); } };
  game.modelFx = new ModelFx(game);
  game.meteors = new Meteors(game);
  const put = (key, ds) => { const s = S + ds; const m = new Model(key, e, s, surf.heightAt(s / e.radius), 1); m.grounded = true; game.models.push(m); return m; };
  const hit = (vi, L = 3) => {
    const g = e.gm / e.radius ** 2, ph = impactSize(L, vi, g, 2650);
    return game.meteors.launch({ body: e, s: S, y: surf.heightAt(S / e.radius), vi, E: ph.E, kg: ph.kg, Df: ph.Df, L, name: 'the boulder' });
  };
  const run = (secs, h = 1 / 30, watch = null) => {
    for (let t = 0; t < secs && game.meteors.busy; t += h) {
      stepModels(game.models, sys, h, surfaceOf, []);
      game.modelFx.step(h); game.meteors.step(h, h); game.impactFx.step(h, sys);
      if (watch) watch(game.meteors);
    }
  };
  return { sys, e, S, game, toasts, put, hit, run, met: game.meteors, fx: game.modelFx };
}

test('a hard rock impact throws up tens of thousands of pieces that all come back down', () => {
  const w = world();
  const n = w.hit(5000);
  assert.ok(n > 10000, `pieces: ${n}`);
  const c = w.met.clouds[0];
  // The ejected mass is shared out over the pieces (by the real spread of speeds).
  let M = 0;
  for (let i = 0; i < c.n; i++) M += c.M[i];
  const Mej = 2600 * 0.08 * c.Df ** 3;
  assert.ok(Math.abs(M / Mej - 1) < 0.1, `mass kept: ${M.toExponential(2)} vs ${Mej.toExponential(2)}`);
  let maxHot = 0, maxUp = 0;
  w.run(120, 1 / 30, (met) => {
    const k = met.clouds[0];
    if (!k) return;
    let hot = 0;
    for (let i = 0; i < k.n; i += 7) if (k.A[i] && k.T[i] > 900) hot++;
    maxHot = Math.max(maxHot, hot);
    for (let i = 0; i < k.n; i += 50) if (k.A[i]) maxUp = Math.max(maxUp, Math.hypot(k.X[i], k.Y[i]) - w.e.radius);
  });
  assert.equal(w.met.clouds.length, 0, 'the shower is over');
  assert.ok(maxHot > 100, `glowing pieces in flight: ${maxHot}`);
  assert.ok(maxUp > 50, `thrown up into the sky: ${maxUp.toFixed(0)} m`);
  assert.ok(w.toasts.some((t) => /meteor shower/.test(t)));
  assert.ok(w.toasts.some((t) => /is over: [\d,]+ came down/.test(t)), w.toasts.join(' | '));
});

test('falling meteorites batter, heat and burn what they land on; the ground is scorched', () => {
  const w = world();
  const near = w.put('house', 120), far = w.put('house', 30000);
  w.hit(5000, 4);
  let qmax = 0;
  w.run(200, 1 / 30, (met) => { for (const k of met.clouds) for (let i = 0; i < 4096; i += 1) if (k.sumQ[i]) qmax = Math.max(qmax, k.sumQ[i] / k.binArea(i)); });
  assert.ok(qmax > 1e5, `heat that came down: ${qmax.toExponential(2)} J/m²`);
  const D = near.dmg;
  assert.ok(D && (D.burn > 0.05 || D.t > 0.02 || !w.game.models.includes(near)), `the house under the shower is hit: ${JSON.stringify(D)}`);
  assert.ok(!far.dmg || far.dmg.t < 0.01, 'one far away is not');
  assert.ok(w.fx.scorches.some((q) => q.meteor), 'scorch marks where hot rock came down');
});

test('on the Moon nothing glows on the way down and nothing burns up (no air)', () => {
  const w = world('moon');
  w.hit(1200);
  let reheated = false;
  const T0 = new Map();
  w.run(400, 1 / 20, (met) => {
    const k = met.clouds[0];
    if (!k) return;
    for (let i = 0; i < k.n; i += 13) {
      if (!k.A[i]) continue;
      const p = T0.get(i);
      if (p !== undefined && k.T[i] > p + 1) reheated = true;
      T0.set(i, k.T[i]);
    }
  });
  assert.ok(!reheated, 'pieces only cool in vacuum');
  assert.equal(w.met.fires.length, 0, 'no fire without oxygen');
  assert.ok(!w.toasts.some((t) => /burned up/.test(t)));
});

test('in air, small fast pieces are slowed hard and burn up as meteors; a big crater blows a hole in the air', () => {
  const w = world();
  // A 2 km asteroid at 20 km/s: the fastest ejecta leaves through the hole it blasted in the atmosphere.
  const n = w.hit(20000, 2000);
  assert.ok(n > 100000, `hundreds of thousands of pieces: ${n}`);
  const c = w.met.clouds[0];
  assert.ok(c.hole, 'the crater is wider than many scale heights: the air is blown away');
  w.run(1500, 5);
  assert.ok(c.burned > 100, `some burned up coming back in: ${c.burned}`);
  assert.ok(c.landed > n * 0.3, `most came down: ${c.landed}`);
});

test('worlds crashing together report where and how fast they hit', () => {
  const sys = SolarSystem.real();
  const earth = sys.get('earth');
  const rock = sys.add(makeBody({ id: 'rock1', name: 'Rock', kind: 'rocky', gm: 6.674e-11 * 1e15, radius: 5000 }));
  Object.assign(rock, { x: earth.x + earth.radius + 4000, y: earth.y, vx: earth.vx - 15000, vy: earth.vy });
  const v0 = Math.hypot(rock.vx - earth.vx, rock.vy - earth.vy);
  sys.merge(earth, rock);
  const ev = sys.events.find((q) => q.type === 'merge');
  assert.ok(ev && Math.abs(ev.v - v0) < 1e-6, `impact speed ${ev?.v} vs ${v0}`);
  assert.ok(ev.dx > 0 && Math.abs(ev.dy) < ev.dx * 0.01, `from the side it came in on: ${ev.dx}, ${ev.dy}`);
});
