import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem } from '../../src/physics/system.js';
import { Explorer, surfaceOf } from '../../src/physics/explorer.js';
import { oceanOf, waveNumber, groupSpeed } from '../../src/world/ocean.js';
import { Model, stepModels } from '../../src/world/models.js';

const G = 9.81;
const SHORE = 2931265; // a beach on the Earth (m along the surface)

test('wave dispersion: deep water k = ω²/g, shallow water c = √(gd)', () => {
  const w = (2 * Math.PI) / 10; // a 10 s swell
  assert.ok(Math.abs(waveNumber(w, 4000, G) / ((w * w) / G) - 1) < 1e-6);
  // Deep: group speed is half the phase speed (g/2ω).
  assert.ok(Math.abs(groupSpeed(w, 4000, G) / (G / (2 * w)) - 1) < 1e-3);
  // Shallow: both tend to √(gd).
  const d = 0.5;
  const c = w / waveNumber(w, d, G);
  assert.ok(Math.abs(c / Math.sqrt(G * d) - 1) < 0.01, `c = ${c.toFixed(3)} vs √(gd) = ${Math.sqrt(G * d).toFixed(3)}`);
  assert.ok(Math.abs(groupSpeed(w, d, G) / Math.sqrt(G * d) - 1) < 0.02);
  // Exact: ω² = gk·tanh(kd) at a middling depth.
  const k = waveNumber(w, 20, G);
  assert.ok(Math.abs((G * k * Math.tanh(k * 20)) / (w * w) - 1) < 1e-3);
});

test('waves break over the shallows: no wave is taller than 0.78 × the depth', () => {
  const sys = SolarSystem.real();
  const oc = oceanOf(surfaceOf(sys.get('earth')));
  assert.ok(oc, 'the Earth has a sea');
  // Find the shallow water off this beach.
  let checked = 0;
  for (let s = SHORE - 400; s < SHORE + 400; s += 4) {
    const d = -oc.bedAt(s);
    if (!(d > 0.4 && d < 6)) continue;
    let lo = Infinity, hi = -Infinity;
    for (let t = 0; t < 40; t += 0.25) {
      const e = oc.etaAt(s, t);
      if (!e.wet) continue;
      lo = Math.min(lo, e.eta); hi = Math.max(hi, e.eta);
    }
    if (!(hi > lo)) continue;
    checked++;
    // Crest to trough, with room for run-up and the Stokes crest.
    assert.ok(hi - lo < 0.78 * d * 1.35 + 0.15, `at ${d.toFixed(2)} m deep the waves are ${(hi - lo).toFixed(2)} m`);
  }
  assert.ok(checked > 5, `checked ${checked} spots`);
});

test('a calm sea goes flat', () => {
  const sys = SolarSystem.real();
  const oc = oceanOf(surfaceOf(sys.get('earth')));
  oc.calm = 0;
  for (let t = 0; t < 20; t += 1) assert.ok(Math.abs(oc.etaAt(SHORE - 2000, t).eta) < 0.05);
  oc.calm = 1;
});

function offshore(sys, depth) {
  const oc = oceanOf(surfaceOf(sys.get('earth')));
  for (let s = SHORE; s > SHORE - 3000; s -= 5) if (-oc.bedAt(s) > depth) return s;
  throw new Error('no deep water');
}

test('in deep water a light suit floats at the surface and the dive suit sinks to the bottom', () => {
  for (const [suit, floats] of [['real', true], ['tough', false]]) {
    const sys = SolarSystem.real();
    const e = sys.get('earth');
    const ex = new Explorer(sys);
    ex.suit = suit;
    const s = offshore(sys, 12);
    ex.land(e, s / e.radius);
    for (let i = 0; i < 60 * 40; i++) { sys.t += 1 / 60; ex.advance(1 / 60); }
    const oc = oceanOf(surfaceOf(e));
    const top = oc.etaAt(ex.arcS(), sys.t).eta;
    const feet = ex.r - e.radius;
    if (floats) {
      assert.ok(!ex.grounded && ex.water.sub > 0.2 && ex.water.sub < 1, `${suit}: floating (${ex.water.sub.toFixed(2)} under)`);
      assert.ok(Math.abs(feet - top) < 2, `${suit}: at the surface`);
    } else assert.ok(feet < top - 8, `${suit}: down at ${(feet - top).toFixed(1)} m`);
  }
});

test('models float or sink by Archimedes, and a car fills up and goes down', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth');
  const s = offshore(sys, 15);
  const oc = oceanOf(surfaceOf(e));
  const mk = (k) => new Model(k, e, s, 2);
  const house = mk('house'), rock = mk('boulder'), car = mk('car');
  const all = [house, rock, car];
  for (let i = 0; i < 50 * 20; i++) { sys.t += 0.02; stepModels(all, sys, 0.02, surfaceOf); oc.tick(0.02, sys.t, s, 200); }
  const top = oc.etaAt(s, sys.t).eta;
  assert.ok(house.sub > 0.2 && house.sub < 0.95 && !house.grounded, `the house floats (${house.sub.toFixed(2)} under)`);
  assert.ok(rock.grounded && rock.y < top - 10, `the boulder is on the sea bed (${rock.y.toFixed(1)} m, ${rock.grounded})`);
  // Give the car a few minutes: water gets in and it sinks.
  for (let i = 0; i < 50 * 120; i++) { sys.t += 0.02; stepModels(all, sys, 0.02, surfaceOf); oc.tick(0.02, sys.t, s, 200); }
  assert.ok(car.y < top - 10, `the car sank (at ${car.y.toFixed(1)} m)`);
});

test('a model resized bigger pushes aside more water but floats at the same draft', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth');
  const s = offshore(sys, 40);
  const oc = oceanOf(surfaceOf(e));
  oc.calm = 0;
  const a = new Model('ship', e, s, 0, 0.25), b = new Model('ship', e, s, 0, 0.5);
  for (let i = 0; i < 50 * 30; i++) { sys.t += 0.02; stepModels([a, b], sys, 0.02, surfaceOf); oc.tick(0.02, sys.t, s, 200); }
  assert.ok(b.volume / a.volume > 7.9 && b.volume / a.volume < 8.1);
  assert.ok(Math.abs(a.sub - b.sub) < 0.05, `${a.sub.toFixed(3)} vs ${b.sub.toFixed(3)}`);
});

function overSea(suit, depth, height) {
  const sys = SolarSystem.real();
  const e = sys.get('earth');
  const s = offshore(sys, depth);
  const ex = new Explorer(sys);
  ex.suit = suit;
  ex.land(e, s / e.radius);
  const th = Math.atan2(ex.py, ex.px);
  ex.grounded = false;
  ex.px = (e.radius + height) * Math.cos(th); ex.py = (e.radius + height) * Math.sin(th);
  const w = sys.planarSpin(e);
  ex.vx = -w * ex.py; ex.vy = w * ex.px;
  return { sys, e, ex, s, oc: oceanOf(surfaceOf(e)) };
}

test('at high time warp the dive suit sinks steadily to the sea bed where it went in (no jump to the bottom)', () => {
  const { sys, e, ex, s, oc } = overSea('tough', 20, 0.5);
  let last = ex.r - e.radius, worst = 0;
  for (let i = 0; i < 60; i++) {
    sys.t += 2; ex.advance(2); oc.tick(0.1, sys.t, ex.arcS(), 100);
    const y = ex.r - e.radius;
    if (i >= 2) worst = Math.max(worst, last - y); // (after the plunge in)
    last = y;
  }
  assert.ok(worst < 2 * 1.2, `never drops more than ~1 m/s × 2 s in a frame (worst ${worst.toFixed(2)} m)`);
  assert.ok(ex.grounded && Math.abs(last - ex.groundAt(ex.phiB)) < 0.05, 'resting on the sea bed');
  assert.ok(Math.abs(ex.arcS() - s) < 5, `still where it went in (${(ex.arcS() - s).toFixed(1)} m away)`);
});

test('floating at high time warp keeps its place on the turning world', () => {
  const { sys, e, ex, s, oc } = overSea('real', 20, 0.5);
  for (let i = 0; i < 600; i++) { sys.t += 1 / 60; ex.advance(1 / 60); oc.tick(1 / 60, sys.t, ex.arcS(), 100); }
  const s0 = ex.arcS();
  for (let i = 0; i < 100; i++) { sys.t += 5; ex.advance(5); }
  assert.ok(!ex.grounded && ex.water.sub > 0.3, 'still floating');
  assert.ok(Math.abs(ex.arcS() - s0) < 2, `drifted ${(ex.arcS() - s0).toFixed(1)} m in 500 s`);
  assert.ok(Math.abs(ex.arcS() - s) < 10);
});

test('dropped at high time warp, he still meets the water surface at the right speed', () => {
  const { sys, e, ex, oc } = overSea('real', 20, 5);
  oc.calm = 0; // (a flat sea: wave motion would add to the impact speed)
  const said = [];
  for (let i = 0; i < 5; i++) { sys.t += 3; ex.advance(3); oc.tick(0.1, sys.t, ex.arcS(), 100); said.push(...ex.messages.map((m) => m.text)); ex.messages.length = 0; }
  const m = said.join(' ').match(/Splash! (\d+) m\/s/);
  assert.ok(m, `a splash: ${said.join(' | ')}`);
  assert.ok(Math.abs(+m[1] - Math.sqrt(2 * G * 5)) <= 1.5, `hit at ${m[1]} m/s (√(2gh) = ${Math.sqrt(2 * G * 5).toFixed(1)})`);
  assert.equal(said.filter((t) => /Splash/.test(t)).length, 1, 'one splash, not a string of them');
  oc.calm = 1;
});

test('models knock into each other: a car shoved into a house bounces back, and the house stays put', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth');
  const surf = surfaceOf(e);
  let S = SHORE + 300;
  while (surf.heightAt(S / e.radius) < 3) S += 10;
  const bed = (s) => surf.heightAt(s / e.radius);
  // (Sliding on the ground stops a thing in about v/3.5 m, Globe Playground's friction.)
  const car = new Model('car', e, S, bed(S) + 0.3);
  const gap0 = (car.dims().w + new Model('house', e, 0, 0).dims().w) / 2 + 1.2;
  const house = new Model('house', e, S + gap0, bed(S + gap0) + 0.3);
  const all = [car, house];
  for (let i = 0; i < 100; i++) { sys.t += 0.02; stepModels(all, sys, 0.02, surfaceOf); }
  assert.ok(Math.abs(car.vs) < 0.01, 'a parked car holds on its brakes');
  const h0 = house.s;
  car.vs = 12;
  let minGap = Infinity, bounced = false;
  for (let i = 0; i < 150; i++) {
    sys.t += 0.02; stepModels(all, sys, 0.02, surfaceOf);
    minGap = Math.min(minGap, house.s - car.s - (car.dims().w + house.dims().w) / 2);
    if (car.vs < -0.5) bounced = true;
  }
  assert.ok(bounced, 'the car bounced back');
  assert.ok(minGap > -1, `it never drove through the house (overlap ${(-minGap).toFixed(2)} m)`);
  assert.ok(Math.abs(house.s - h0) < 0.5, 'the house barely moved');
});

test('a thrown boulder lands with a small bounce and slides to a stop', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth');
  const surf = surfaceOf(e);
  let S = SHORE + 300;
  while (surf.heightAt(S / e.radius) < 3) S += 10;
  const rock = new Model('boulder', e, S, surf.heightAt(S / e.radius) + 10);
  rock.vs = 8; rock.vy = 3;
  let maxUp = 0, landed = false;
  for (let i = 0; i < 500; i++) {
    sys.t += 0.02; stepModels([rock], sys, 0.02, surfaceOf);
    if (rock.grounded) landed = true;
    if (landed) maxUp = Math.max(maxUp, rock.vy);
  }
  assert.ok(landed && maxUp < 3, `a little bounce (${maxUp.toFixed(2)} m/s)`);
  assert.ok(rock.grounded && Math.abs(rock.vs) < 0.01, 'at rest');
});

test('a star boils a smooth hollow into the sea: no walls of water, and the deep sea bed stays covered', () => {
  const sys = SolarSystem.real();
  const e = sys.get('earth'), surf = surfaceOf(e), oc = oceanOf(surf);
  // A deep-sea spot.
  let s = 1e6;
  while (surf.heightAt(s / e.radius) > -1500) s += 37e3;
  const z = { s, r: 140, d: 80, k: 1 };
  oc.dry = [z];
  const o = {};
  const at = (x) => { oc.wave(x, 0, o, 1e9); return { eta: o.eta, wet: o.wet, foam: o.foam }; };
  const mid = at(s), far = at(s + 2000);
  assert.ok(mid.wet, 'the sea bed far below is not laid bare');
  assert.ok(far.eta - mid.eta > 60 && far.eta - mid.eta < 100, `a hollow about as deep as asked: ${far.eta - mid.eta}`);
  assert.ok(mid.foam > 0.5, 'boiling, churned to foam');
  // Smooth: the steepest slope across it is gentle (a wall would be near-vertical).
  let steep = 0, prev = at(s - 300).eta;
  for (let x = s - 298; x <= s + 300; x += 2) { const v = at(x).eta; steep = Math.max(steep, Math.abs(v - prev) / 2); prev = v; }
  assert.ok(steep < 1.2, `slope ${steep.toFixed(2)}`);
  // In shallow water (or with no depth limit) the middle does boil dry.
  z.d = undefined;
  assert.equal(at(s).wet, false);
  oc.dry = [];
});
