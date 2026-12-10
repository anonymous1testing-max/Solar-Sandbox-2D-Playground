import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem } from '../../src/physics/system.js';
import { surfaceOf } from '../../src/physics/explorer.js';
import { Model, stepModels } from '../../src/world/models.js';
import { ImpactFx } from '../../src/world/impacts.js';
import { ModelFx, KG, dmgOf, thOf } from '../../src/world/damage.js';
import { fracture } from '../../src/world/fracture.js';
import { RiftEvent } from '../../src/world/rift.js';
import { MODEL_META } from '../../src/data/models-data.js';

const SHORE = 2931265; // a beach on the Earth (m along the surface)

function world(bodyId = 'earth') {
  const sys = SolarSystem.real();
  const e = sys.get(bodyId);
  const surf = surfaceOf(e);
  let S = bodyId === 'earth' ? SHORE + 300 : 1000;
  while (surf.sea && surf.heightAt(S / e.radius) < 3) S += 10;
  const toasts = [];
  const game = {
    sys, models: [], impactFx: new ImpactFx(), explorer: null, camera: null,
    emit(type, d) { if (type === 'toast') toasts.push(d.text); },
  };
  game.modelFx = new ModelFx(game);
  const put = (key, ds = 0, scale = 1) => {
    const s = S + ds;
    const m = new Model(key, e, s, surf.heightAt(s / e.radius), scale);
    m.grounded = true;
    game.models.push(m);
    return m;
  };
  const run = (secs, h = 0.05) => {
    for (let t = 0; t < secs; t += h) { stepModels(game.models, sys, h, surfaceOf, []); game.modelFx.step(h); game.impactFx.step(h, sys); }
  };
  return { sys, e, surf, S, game, toasts, put, run, fx: game.modelFx };
}

test('Kinney–Graham overpressure: huge close in, ~1 atm a few m/kg^⅓ out, tiny far away', () => {
  assert.ok(KG(0.5) > 30);
  assert.ok(KG(3) > 0.8 && KG(3) < 5);
  assert.ok(KG(100) < 0.01);
  for (let z = 0.2; z < 200; z *= 1.3) assert.ok(KG(z * 1.3) < KG(z), 'falls with distance');
});

test('a big blast shatters a house close by, only shakes and scratches one far away', () => {
  const w = world();
  const near = w.put('house', 150), far = w.put('house', 1000);
  w.fx.blast({ body: w.e, s: w.S, y: near.y, Mt: 1e-3, Rc: 20, type: 1 });
  w.run(3);
  assert.ok(!w.game.models.includes(near), 'the near house is gone');
  assert.ok(w.fx.frags.length > 20, 'into many pieces');
  assert.ok(w.game.models.includes(far), 'the far one stands');
  const D = far.dmg;
  assert.ok(D && D.t < 1 && (D.scr > 0 || D.burn > 0), 'but is marked');
  assert.ok(w.toasts.some((t) => /shattered/.test(t)));
});

test('blasts add up: hit after hit, a model is finally blown apart', () => {
  const w = world();
  const m = w.put('car', 0);
  let n = 0;
  while (w.game.models.includes(m) && n < 40) {
    w.fx.apply({ m, kind: 'blast', s: 2.2, u: 40, tau: 0.1, dp: 75, o: { s: w.S - 50, y: m.y } });
    n++;
  }
  assert.ok(n > 2 && n < 40, `broke after ${n} blasts`);
  assert.ok(m.dmg.crk > 0.5 && m.dmg.hol > 0.3);
});

test('debris flies, falls and comes to rest on the ground', () => {
  const w = world();
  const m = w.put('tower', 0);
  w.fx.shatter(m, { s: 5, u: 60, tau: 0.2, kind: 'blast', o: { s: w.S - 30, y: m.y + 5 } });
  assert.ok(w.fx.frags.length >= 12);
  const top = Math.max(...w.fx.frags.map((f) => f.y));
  w.run(30);
  const resting = w.fx.frags.filter((f) => f.asleep).length;
  assert.ok(resting > w.fx.frags.length * 0.8, `${resting}/${w.fx.frags.length} at rest`);
  for (const f of w.fx.frags) { const g = w.surf.heightAt((((f.s / w.e.radius) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), 2); assert.ok(f.y > g - 1 && f.y < top + 5); }
});

test('fracture cuts a model into pieces that keep all its triangles', () => {
  const meta = MODEL_META.find((q) => q.id === 'house');
  const P = fracture(meta, 40, [1, 0, 0]);
  assert.ok(P.length > 20 && P.length <= 40);
  const tris = P.reduce((a, p) => a + p.tris, 0);
  assert.ok(tris >= meta.ni / 3);
  for (const p of P) assert.equal(p.P.length, p.tris * 9);
});

test('heat: on Earth a hot model catches fire and burns away; on the Moon it only chars and glows', () => {
  const w = world();
  const m = w.put('car', 0);
  let caught = false;
  for (let t = 0; t < 120 && w.game.models.includes(m); t += 0.05) {
    thOf(m).flux = 1.2;
    w.fx.step(0.05);
    if (m._th.fire > 0.5) caught = true;
  }
  assert.ok(caught, 'it caught fire');
  assert.ok(!w.game.models.includes(m), 'and burned away');
  assert.ok(w.toasts.some((t) => /catches fire/.test(t)) && w.toasts.some((t) => /burned away/.test(t)));

  const mo = world('moon');
  const r = mo.put('rover', 0);
  for (let t = 0; t < 20; t += 0.05) { thOf(r).flux = 0.8; mo.fx.step(0.05); }
  assert.equal(r._th.fire, 0, 'no fire without air');
  assert.ok(r._th.T > 0.4 && r._th.skin > 0.1, 'hot and charred');
  // Left alone it cools down slowly (by radiation only).
  const T0 = r._th.T;
  for (let t = 0; t < 10; t += 0.05) mo.fx.step(0.05);
  assert.ok(r._th.T < T0);
});

test('the stellar core goes critical: swells 150×, holds pulsing, collapses, flashes, and ends at 47.65 s', () => {
  const w = world();
  const core = w.put('core', 0);
  const house = w.put('house', 60);
  const L = core.size;
  w.fx.starImpact(core);
  assert.ok(!w.game.models.includes(core), 'the core is destroyed');
  const st = w.fx.stars[0];
  assert.ok(st && w.toasts.some((t) => /goes critical/.test(t)));
  const at = (T) => { while (st.age < T - 1e-9 && !st.done) w.run(Math.min(0.05, T - st.age), 0.05); return st.radius / (L * 0.5); };
  assert.ok(Math.abs(at(12) - (1 + 149 * 0.5)) < 3, 'half way up at 12 s');
  assert.ok(Math.abs(at(27) / 150 - 1) < 0.045, 'a hundred and fifty times (breathing by a few per cent)');
  for (let k = 0; k < 120; k++) w.run(0.05);
  assert.ok(st.shells.length > 0, 'it throws off its outer layers as it pulses');
  assert.ok(house._th && house._th.T > 0.2, 'the house next to it heats up');
  const dent = w.e.dents[w.e.dents.length - 1];
  assert.ok(dent.r > L * 0.5 * 100, 'the ground under it is boiled away');
  let flashed = false;
  while (!st.done) { w.run(0.05); if (st.flashA > 0) flashed = true; }
  assert.ok(flashed, 'a white flash at the end');
  assert.ok(Math.abs(st.age - 47.65) < 0.1);
  assert.equal(w.fx.stars.length, 0);
  assert.ok(w.toasts.some((t) => /collapse complete/.test(t)));
});

test('a model swallowed by the star burns away inside it', () => {
  const w = world();
  const core = w.put('core', 0);
  const car = w.put('car', 30);
  w.fx.starImpact(core);
  w.run(29);
  assert.ok(!w.game.models.includes(car), 'gone');
  assert.ok(w.toasts.some((t) => /burned away/.test(t)));
});

test('the rainbow rift pulls in small models, leaves big ones, rains fire, then puts them back and explodes', () => {
  const w = world();
  w.game.camera = { w: 400, h: 800, scale: 2, toScreen: () => [0, 0] };
  const cube = w.put('rift', 0);
  const crystal = w.put('crystal', 30, 0.4); // smaller than the cube
  const house = w.put('house', 60);
  const s0 = crystal.s;
  const a = new RiftEvent(w.fx, cube);
  w.fx.rifts.push(a);
  assert.equal(a.cap.length, 1, 'only the small one is caught');
  assert.ok(crystal.frozen && !house.frozen);
  w.run(3.3);
  assert.ok(crystal.hidden, 'swallowed');
  assert.ok(cube.y > a.y0 + cube.size * 0.5, 'the cube hovers');
  w.run(6);
  assert.ok(a.landed.length > 3, 'beams land and chain');
  assert.ok(a.I > 0.5, 'the debris rain is on');
  while (!a.done) w.run(0.5);
  assert.ok(a.t > 35 && a.t < 40, `ends at ${a.t.toFixed(1)} s`);
  assert.ok(!crystal.hidden && !crystal.frozen && Math.abs(crystal.s - s0) < 1e-6, 'put back');
  assert.ok(w.toasts.some((t) => /cascade complete/.test(t)));
  w.run(1);
  assert.ok(!w.game.models.includes(cube), 'the cube is gone in the blast');
  assert.ok(dmgOf(house).char > 0.3, 'the house is charred');
  assert.ok(w.fx.scorches.length === 1);
});

test('a model on red-hot ground cooks from below', () => {
  const w = world();
  const house = w.put('house', 0);
  w.e.scorch = 1.4;
  for (let k = 0; k < 200; k++) { w.e.scorch = 1.4; w.run(0.05); }
  assert.ok(house._th && house._th.T > 0.3, `it heats up: ${house._th?.T}`);
  assert.ok(house._th.skin > 0, 'and starts to char');
});
