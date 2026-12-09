import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem } from '../../src/physics/system.js';
import { Explorer, JUMP, surfaceOf, BODY_DENSITY } from '../../src/physics/explorer.js';
import { Surface, interiorAt } from '../../src/world/terrain.js';

/**
 * Run the explorer for t seconds in 1/60 s frames. The planets stay where they
 * are, but the clock runs so the worlds keep turning under the astronaut.
 */
function run(ex, t, each) {
  const frames = Math.round(t * 60);
  for (let i = 0; i < frames; i++) {
    ex.sys.t += 1 / 60;
    ex.advance(1 / 60);
    if (each && each(i / 60) === false) return;
  }
}

function standing(id, phi = 0.3) {
  const sys = SolarSystem.real();
  const ex = new Explorer(sys);
  const b = sys.get(id);
  ex.land(b, phi);
  ex.updateTides();
  ex.tx = 0; ex.ty = 0;
  return { sys, ex, b };
}

for (const [id, g] of [['earth', 9.80], ['moon', 1.62], ['mars', 3.71]]) {
  test(`jumping on ${id} reaches v²/2g`, () => {
    // Find flat dry ground so the apex is measured cleanly (not the sea bed).
    let phi = 1.0;
    const s = surfaceOf(SolarSystem.real().get(id));
    while (Math.abs(s.slopeAt(phi)) > 0.03 || (s.sea && s.heightAt(phi) < 5)) phi += 1e-5;
    const { ex, b } = standing(id, phi);
    const start = ex.r;
    ex.input.jump = true;
    let apex = 0;
    run(ex, 20, () => { apex = Math.max(apex, ex.r - start); if (ex.grounded) return false; });
    const expected = (JUMP * JUMP) / (2 * g);
    // Spin of the planet adds a tiny centrifugal lift; slopes tilt the jump.
    assert.ok(Math.abs(apex - expected) / expected < 0.15, `${id} apex ${apex.toFixed(3)} vs ${expected.toFixed(3)}`);
    assert.ok(ex.grounded, 'landed again');
  });
}

test('falling 100 m on the Moon takes sqrt(2h/g)', () => {
  const { ex, b } = standing('moon');
  ex.grounded = false;
  const up = ex.up();
  ex.px += up[0] * 100; ex.py += up[1] * 100;
  let t = 0;
  run(ex, 30, (tt) => { t = tt; if (ex.grounded) return false; });
  const expected = Math.sqrt((2 * 100) / 1.62);
  assert.ok(Math.abs(t - expected) < 0.4, `fell in ${t.toFixed(2)} s, expected ${expected.toFixed(2)}`);
});

test('skydiving on Earth hits terminal velocity', () => {
  const { ex, b } = standing('earth');
  ex.grounded = false;
  const up = ex.up();
  // 3 km above the surface (sea level here: phi 0.3 is over the ocean).
  const r0 = b.radius + Math.max(0, ex.groundAt(ex.phiB)) + 3000;
  ex.px = up[0] * r0; ex.py = up[1] * r0;
  ex.vx = 0; ex.vy = 0; // start at rest relative to the stars, so wind matters a bit
  const w = ex.planar();
  ex.vx = -w * ex.py; ex.vy = w * ex.px; // at rest relative to the air
  let vmax = 0;
  run(ex, 30, () => {
    const vr = Math.hypot(ex.vx + w * ex.py, ex.vy - w * ex.px);
    vmax = Math.max(vmax, vr);
  });
  // Up at 3–6 km the air is thinner (ρ ≈ 0.7–0.9 kg/m³): v_t = √(2mg/ρCdA) ≈ 60–64 m/s
  assert.ok(vmax > 55 && vmax < 68, `terminal ${vmax.toFixed(1)}`);
});

test('walking follows the ground', () => {
  const { ex, b } = standing('moon');
  const phi0 = ex.phiB;
  ex.input.right = true;
  run(ex, 10);
  assert.ok(ex.grounded);
  const moved = (phi0 - ex.phiB) * b.radius;
  assert.ok(moved > 3 && moved < 25, `walked ${moved.toFixed(1)} m`);
  assert.ok(Math.abs(ex.altitude()) < 0.05);
});

test('a circular orbit stays put without thrust', () => {
  const sys = SolarSystem.real();
  const ex = new Explorer(sys);
  ex.orbit(sys.get('moon'), 100e3);
  const r0 = ex.r;
  const T = ex.orbitInfo().period;
  for (let i = 0; i < 200; i++) ex.advance(T / 200);
  assert.ok(Math.abs(ex.r - r0) / r0 < 1e-3, `drift ${ex.r - r0}`);
  assert.ok(Math.abs(T - 7070) < 150, `period ${T}`);
});

test('a rocket can reach orbit from the Moon', () => {
  const { ex, b } = standing('moon', 1.0);
  ex.engine = 'rocket';
  ex.input.thrust = true;
  // Climb, then pitch over toward the horizon, nosing down while still rising.
  run(ex, 600, (t) => {
    const [ux, uy] = ex.up();
    const vr = ex.vx * ux + ex.vy * uy;
    ex.attitude = t < 12 ? 0 : -Math.PI / 2 - Math.max(-0.5, Math.min(0.5, vr / 300));
    const o = ex.orbitInfo();
    if (o.bound && o.periapsis > 5e3) { ex.input.thrust = false; return false; }
  });
  const o = ex.orbitInfo();
  assert.ok(o.bound && o.periapsis > 5e3, JSON.stringify(o));
  assert.ok(!ex.grounded);
});

test('sinking into Jupiter crushes a real spacesuit', () => {
  const sys = SolarSystem.real();
  const ex = new Explorer(sys);
  ex.suit = 'real';
  const j = sys.get('jupiter');
  ex.home = j;
  ex.px = j.radius + 1000; ex.py = 0;
  const w = sys.planarSpin(j);
  ex.vx = 0; ex.vy = w * ex.px;
  run(ex, 3600 * 3);
  assert.equal(ex.alive, false);
  assert.match(ex.deathReason, /Crushed/);
});

function dive(id, days, setup) {
  const sys = SolarSystem.real();
  const ex = new Explorer(sys);
  const b = sys.get(id);
  ex.home = b;
  ex.px = b.radius + 1000; ex.py = 0;
  const w = sys.planarSpin(b);
  ex.vx = 0; ex.vy = w * ex.px;
  if (setup) setup(ex, b);
  // Big frames, like high time warp.
  const log = [];
  for (let i = 0; i < days * 24; i++) {
    sys.t += 3600;
    ex.updateTides();
    ex.advance(3600);
    const inn = interiorAt(b, ex.r);
    log.push({ depth: b.radius - ex.r, rho: inn.rho, T: inn.T, p: inn.p });
  }
  return { ex, b, log };
}

test('a dive suit sinks into Jupiter until it floats in the hot dense depths', () => {
  const { ex, b, log } = dive('jupiter', 150);
  assert.equal(ex.alive, true);
  // Pressure and temperature only ever rise on the way down.
  const last = log.at(-1);
  assert.ok(last.p > 1e10 && last.T > 3000, JSON.stringify(last));
  // Neutral buoyancy: it settles where the fluid is about as dense as the astronaut.
  assert.ok(last.rho / BODY_DENSITY > 0.85 && last.rho / BODY_DENSITY < 1.02, `floating at ${last.rho.toFixed(0)} kg/m³, ${(last.depth / 1e3).toFixed(0)} km down`);
  const w = ex.sys.planarSpin(b);
  const vrel = Math.hypot(ex.vx + w * ex.py, ex.vy - w * ex.px);
  assert.ok(vrel < 0.5, `at rest in the fluid (${vrel} m/s)`);
});

test('a custom giant too thin to hold you up keeps sinking towards its centre', () => {
  // A puffy giant (a tenth of Jupiter's mass in Jupiter's size): even its
  // centre is less dense than the astronaut.
  const { ex, b, log } = dive('jupiter', 500, (ex, b) => { b.gm *= 0.1; });
  assert.equal(ex.alive, true);
  assert.ok(log.every((e) => e.rho < BODY_DENSITY));
  // Gravity fades towards the centre, so the sinking slows, but never stops.
  assert.ok(ex.r < b.radius * 0.4, `deep down at ${(ex.r / b.radius).toFixed(3)} R`);
  assert.ok(log.at(-1).depth > log.at(-24 * 10).depth, 'still sinking');
});

test('ground the astronaut walks on matches the globe shape', () => {
  const sys = SolarSystem.real();
  const s = new Surface(sys.get('earth'));
  // Large-scale height and the full profile agree to within the fine detail.
  let worst = 0;
  for (let i = 0; i < 50; i++) {
    const phi = i * 0.125;
    const big = s.large(Math.cos(phi), Math.sin(phi), 0);
    worst = Math.max(worst, Math.abs(s.heightAt(phi) - big));
  }
  assert.ok(worst < 1500, `fine detail ${worst}`);
});

// ---- atmosphere, drag and reentry heating ------------------------------

import { MASS, CDA, BURN_K, machDrag } from '../../src/physics/explorer.js';
import { airDensity, airPressure, soundSpeed } from '../../src/world/terrain.js';

function flyFrom(id, setup, dt = 1 / 60, suit = 'real') {
  const sys = SolarSystem.real();
  const ex = new Explorer(sys);
  ex.suit = suit;
  const b = sys.get(id);
  setup(ex, b, sys);
  ex.tx = 0; ex.ty = 0;
  const w = sys.planarSpin(b);
  const rel = () => Math.hypot(ex.vx + w * ex.py, ex.vy - w * ex.px);
  const peak = { q: 0, qAlt: 0, g: 0, gAlt: 0, T: 0, M: 0, v: 0 };
  let t = 0;
  while (t < 5000 && ex.alive && !ex.grounded) {
    sys.t += dt; ex.advance(dt); t += dt;
    const alt = ex.r - b.radius;
    if (ex.heatFlux > peak.q) { peak.q = ex.heatFlux; peak.qAlt = alt; }
    if (ex.gForce > peak.g && alt > 1000) { peak.g = ex.gForce; peak.gAlt = alt; } // reentry, not the splash
    peak.T = Math.max(peak.T, ex.skinT); peak.M = Math.max(peak.M, ex.mach);
    peak.v = Math.max(peak.v, alt < 60e3 ? rel() : 0);
  }
  return { ex, b, t, peak };
}
const atRest = (alt) => (ex, b, sys) => {
  ex.orbit(b, alt, 0.5);
  const w = sys.planarSpin(b); ex.vx = -w * ex.py; ex.vy = w * ex.px;
};

test('Earth air follows the US Standard Atmosphere', () => {
  const e = SolarSystem.real().get('earth');
  for (const [km, rho, p] of [[0, 1.225, 101325], [11, 0.3639, 22632], [32, 0.01322, 868], [86, 6.958e-6, 0.3734]]) {
    assert.ok(Math.abs(airDensity(e, km * 1e3) / rho - 1) < 0.01, `ρ at ${km} km`);
    assert.ok(Math.abs(airPressure(e, km * 1e3) / p - 1) < 0.01, `p at ${km} km`);
  }
  assert.ok(Math.abs(soundSpeed(e, 0) - 340) < 3, 'sound speed at sea level');
  assert.ok(Math.abs(soundSpeed(e, 15e3) - 295) < 5, 'sound speed in the stratosphere');
});

test('drag rises through the sound barrier', () => {
  assert.equal(machDrag(0.3), 1);
  assert.ok(machDrag(1) > 1.5 && machDrag(25) > 1.2 && machDrag(25) < machDrag(1.2));
});

test('a skydiver over the sea falls at the terminal speed √(2mg/ρCdA)', () => {
  const { ex, b, sys } = (() => {
    const sys = SolarSystem.real(); const ex = new Explorer(sys); const b = sys.get('earth');
    return { ex, b, sys };
  })();
  const s = surfaceOf(b);
  let phi = 0; while (s.heightAt(phi) > -200) phi += 0.001;
  const th = phi + sys.planarAngle(b), r = b.radius + 2500, w = sys.planarSpin(b);
  ex.home = b; ex.px = r * Math.cos(th); ex.py = r * Math.sin(th); ex.vx = -w * ex.py; ex.vy = w * ex.px; ex.tx = 0; ex.ty = 0;
  let v = 0;
  run(ex, 200, () => { if (ex.r - b.radius < 100) { v = Math.hypot(ex.vx + w * ex.py, ex.vy - w * ex.px); return false; } });
  const want = Math.sqrt((2 * MASS * 9.8) / (airDensity(b, 100) * CDA));
  assert.ok(Math.abs(v / want - 1) < 0.03, `${v.toFixed(1)} vs ${want.toFixed(1)} m/s`);
  assert.ok(want > 50 && want < 58, 'about 54 m/s, like a real skydiver');
});

test('a stratosphere jump from 39 km goes just supersonic, like the record jump', () => {
  const { ex, peak, t } = flyFrom('earth', atRest(39045));
  assert.ok(ex.alive && ex.grounded);
  assert.ok(peak.M > 1.0 && peak.M < 1.35, `peak Mach ${peak.M.toFixed(2)}`);
  assert.ok(peak.v > 300 && peak.v < 420, `peak ${peak.v.toFixed(0)} m/s`);
  assert.ok(t > 220 && t < 330, `${t.toFixed(0)} s to the ground`);
  assert.ok(peak.T < 330, 'no real heating');
});

const fromOrbit = (ex, b) => { ex.orbit(b, 120e3, 0.5); ex.vx *= 0.97; ex.vy *= 0.97; };

test('falling out of low orbit in a real suit burns up high in the atmosphere', () => {
  const { ex, b } = flyFrom('earth', fromOrbit);
  assert.ok(!ex.alive && /Burned up/.test(ex.deathReason), ex.deathReason);
  const alt = ex.r - b.radius;
  assert.ok(alt > 60e3 && alt < 110e3, `burned at ${(alt / 1e3).toFixed(0)} km`);
  assert.ok(ex.skinT > BURN_K);
});

for (const dt of [1 / 60, 16.7]) {
  test(`the dive suit rides out an orbital reentry like a ballistic capsule (frames of ${dt.toFixed(2)} s)`, () => {
    const { ex, peak } = flyFrom('earth', fromOrbit, dt, 'tough');
    // Down on the ground, or splashed down in the sea.
    assert.ok(ex.alive && (ex.grounded || ex.water.sub > 0), `alive ${ex.alive} grounded ${ex.grounded} sub ${ex.water.sub}`);
    assert.ok(peak.q > 0.5e6 && peak.q < 2e6, `peak heating ${(peak.q / 1e6).toFixed(2)} MW/m²`);
    assert.ok(peak.qAlt > 45e3 && peak.qAlt < 75e3, `peak heating at ${(peak.qAlt / 1e3).toFixed(0)} km`);
    assert.ok(peak.g > 5 && peak.g < 12, `peak ${peak.g.toFixed(1)} g`);
    assert.ok(peak.gAlt > 30e3 && peak.gAlt < 60e3, `peak g at ${(peak.gAlt / 1e3).toFixed(0)} km`);
    assert.ok(peak.T > 1100 && peak.T < 2000, `skin ${peak.T.toFixed(0)} K: glowing`);
    assert.ok(peak.M > 20, 'hypersonic');
  });
}

test('a slow fall through Mars\'s thin air hits the ground fast', () => {
  const { ex, b, sys } = (() => { const sys = SolarSystem.real(); return { sys, ex: new Explorer(sys), b: sys.get('mars') }; })();
  atRest(5000)(ex, b, sys); ex.tx = 0; ex.ty = 0;
  const w = sys.planarSpin(b);
  let v = 0;
  run(ex, 300, () => { v = Math.hypot(ex.vx + w * ex.py, ex.vy - w * ex.px); if (ex.grounded) return false; });
  // Terminal speed on Mars is ~8× Earth's (ρ ≈ 0.02 kg/m³, g = 3.7).
  const vt = Math.sqrt((2 * MASS * 3.71) / (airDensity(b, 0) * CDA));
  assert.ok(vt > 150, `Mars terminal speed ${vt.toFixed(0)}`);
});

test('you can fall into the Sun: through the glowing surface and down into the plasma', () => {
  const sys = SolarSystem.real();
  const sun = sys.get('sun');
  const ex = new Explorer(sys);
  ex.orbit(sun, 2000e3, 0);
  const w = sys.planarSpin(sun);
  ex.vx = sun.vx - w * ex.py; ex.vy = sun.vy + w * ex.px;
  let t = 0;
  while (t < 1500 && ex.alive) { sys.advance(0.5, 100, (h) => { ex.updateTides(); ex.advance(h, h); }); t += 0.5; }
  assert.ok(ex.alive, 'the dive suit survives');
  const depth = sun.radius - Math.hypot(ex.px, ex.py);
  assert.ok(depth > 1000e3, `sank ${(depth / 1e3).toFixed(0)} km below the surface`);
  // The star's interior: hot and dense at the centre, thin at the top.
  const c = interiorAt(sun, 1e3), top = interiorAt(sun, sun.radius * 0.9999);
  assert.ok(c.T > 8e6 && c.T < 2e7, `centre ${c.T.toExponential(2)} K`);
  assert.ok(c.rho > 3e4 && top.rho < 1e-2);
  // A real spacesuit is gone the moment it goes under.
  const ex2 = new Explorer(sys); ex2.suit = 'real';
  ex2.orbit(sun, 2000e3, 0);
  ex2.vx = sun.vx - w * ex2.py; ex2.vy = sun.vy + w * ex2.px;
  t = 0;
  while (t < 600 && ex2.alive) { sys.advance(0.5, 100, (h) => { ex2.updateTides(); ex2.advance(h, h); }); t += 0.5; }
  assert.ok(!ex2.alive);
});
