import test from 'node:test';
import assert from 'node:assert/strict';
import { SolarSystem, makeBody } from '../../src/physics/system.js';
import { helperOrbit, lockOrbit, setTidalLock, elementsOf, centreOf } from '../../src/physics/orbits.js';

const AU = 1.495978707e11;
const DAY = 86400;
const G = 6.6743e-11;
const EARTH_GM = 3.986004418e14;

function addWith(sys, spec, pos, opt) {
  const b = makeBody({ id: spec.id, name: spec.id, kind: 'rocky', gm: spec.gm, radius: spec.radius, custom: true });
  const o = helperOrbit(pos, b.gm, opt);
  b.x = pos.x; b.y = pos.y; b.vx = o.vx; b.vy = o.vy;
  sys.add(b);
  return { b, o };
}

/** Track distance to a centre over time: min, max, and when the angle wrapped. */
function watch(sys, b, centre, t, each) {
  let rmin = Infinity, rmax = 0, turns = 0, last = null, firstTurnAt = null;
  const start = sys.t;
  while (sys.t - start < t) {
    sys.advance(Math.min(t - (sys.t - start), DAY), 100000);
    const c = centre();
    const r = Math.hypot(b.x - c.x, b.y - c.y);
    rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
    const ang = Math.atan2(b.y - c.y, b.x - c.x);
    if (last !== null) {
      let d = ang - last; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
      turns += d / (2 * Math.PI);
      if (firstTurnAt === null && Math.abs(turns) >= 1) firstTurnAt = sys.t - start;
    }
    last = ang;
    if (each) each();
  }
  return { rmin, rmax, turns, firstTurnAt };
}

test('helper: a circular orbit at 1.5 AU around the Sun keeps its radius and period among all the planets', () => {
  const sys = SolarSystem.real();
  const sun = sys.get('sun');
  const pos = { x: sun.x + 1.5 * AU * Math.cos(2), y: sun.y + 1.5 * AU * Math.sin(2) };
  const { b, o } = addWith(sys, { id: 'p1', gm: EARTH_GM, radius: 6.4e6 }, pos, { parent: sun, e: 0 });
  assert.ok(Math.abs(o.period / DAY - 671) < 3, `period ${(o.period / DAY).toFixed(1)} d`);
  const w = watch(sys, b, () => sun, o.period * 5);
  assert.ok(w.rmin > 1.47 * AU && w.rmax < 1.53 * AU, `stays near 1.5 AU (${(w.rmin / AU).toFixed(3)}–${(w.rmax / AU).toFixed(3)})`);
  assert.ok(Math.abs(w.turns - 5) < 0.05, `5 orbits in 5 periods (${w.turns.toFixed(3)})`);
});

test('helper: eccentric and retrograde orbits have the asked periapsis, apoapsis and direction', () => {
  const sys = SolarSystem.real();
  const sun = sys.get('sun');
  const pos = { x: sun.x + 2 * AU, y: sun.y };
  const { b, o } = addWith(sys, { id: 'p2', gm: EARTH_GM, radius: 6.4e6 }, pos, { parent: sun, e: 0.5, retro: true });
  assert.ok(Math.abs(o.apo / AU - 6) < 1e-6 && Math.abs(o.peri / AU - 2) < 1e-6);
  const w = watch(sys, b, () => sun, o.period * 1.05);
  assert.ok(Math.abs(w.rmin / (2 * AU) - 1) < 0.02 && Math.abs(w.rmax / (6 * AU) - 1) < 0.03, `${(w.rmin / AU).toFixed(2)}–${(w.rmax / AU).toFixed(2)} AU`);
  assert.ok(w.turns < -0.95, 'goes round clockwise');
  const el = elementsOf(b.x - sun.x, b.y - sun.y, b.vx - sun.vx, b.vy - sun.vy, sun.gm + b.gm);
  assert.ok(el.retro && Math.abs(el.e - 0.5) < 0.03);
});

test('helper: a moon of a moon-less world, and a planet circling a binary star', () => {
  const sys = new SolarSystem();
  const mk = (id, gm, r, x, y, vx, vy) => { const b = makeBody({ id, name: id, kind: 'star', gm, radius: r }); b.x = x; b.y = y; b.vx = vx; b.vy = vy; sys.add(b); return b; };
  const GMs = 1.327e20, d = 0.2 * AU;
  const v = Math.sqrt((2 * GMs) / d) / 2; // equal stars on a circular mutual orbit
  const s1 = mk('a', GMs, 7e8, -d / 2, 0, 0, -v), s2 = mk('b', GMs, 7e8, d / 2, 0, 0, v);
  // Circumbinary planet at 6× the separation: stable for equal stars.
  const { b, o } = addWith(sys, { id: 'cb', gm: EARTH_GM, radius: 6.4e6 }, { x: 0, y: 1.2 * AU }, { parent: s1, parent2: s2, e: 0 });
  const centre = () => centreOf(s1, s2);
  const w = watch(sys, b, centre, o.period * 4);
  assert.ok(w.rmin > 1.1 * AU && w.rmax < 1.3 * AU, `circumbinary ${(w.rmin / AU).toFixed(3)}–${(w.rmax / AU).toFixed(3)} AU`);
  assert.ok(Math.abs(w.turns - 4) < 0.1, `4 turns (${w.turns.toFixed(2)})`);
});

test('a Locked orbit rides exact Kepler rails, period after period', () => {
  const sys = SolarSystem.real();
  const earth = sys.get('earth');
  const pos = { x: earth.x + 2e7, y: earth.y };
  const { b, o } = addWith(sys, { id: 'rail', gm: 1e10, radius: 2e5 }, pos, { parent: earth, e: 0.3 });
  lockOrbit(sys, b, earth);
  sys.refreshFlags();
  const rel0 = [b.x - earth.x, b.y - earth.y];
  // After a whole number of periods it is back where it started, relative to Earth.
  sys.advance(3 * o.period, 1e6);
  const rel = [b.x - earth.x, b.y - earth.y];
  const off = Math.hypot(rel[0] - rel0[0], rel[1] - rel0[1]);
  assert.ok(off < 2e7 * 1e-3, `back at the start after 3 periods (off by ${(off / 1000).toFixed(1)} km)`);
});

test('tidal lock: the same side faces the parent (set once, and forced)', () => {
  for (const mode of ['yes', 'forced']) {
    const sys = SolarSystem.real();
    const earth = sys.get('earth');
    // Well inside the real Moon's orbit, so the Moon doesn't stir it up.
    const pos = { x: earth.x + 6e7, y: earth.y };
    const { b, o } = addWith(sys, { id: 'tl', gm: 4.9e12, radius: 1.7e6 }, pos, { parent: earth, e: 0.05 });
    setTidalLock(sys, b, mode, earth);
    sys.refreshFlags();
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      sys.advance(o.period / 40, 100000);
      const face = Math.atan2(earth.y - b.y, earth.x - b.x);
      let d = sys.planarAngle(b) + Math.PI - face;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      worst = Math.max(worst, Math.abs(d));
    }
    // A set-once lock librates on an eccentric orbit (±2e rad); forced is exact.
    const limit = mode === 'forced' ? 1e-6 : 2.5 * 0.05 + 0.05;
    assert.ok(worst < limit, `${mode}: faces the parent within ${worst.toFixed(4)} rad`);
  }
});

test('the helper\'s choices survive save and load', () => {
  const sys = SolarSystem.real();
  const earth = sys.get('earth');
  const { b } = addWith(sys, { id: 'sv', gm: 1e10, radius: 2e5 }, { x: earth.x + 3e7, y: earth.y }, { parent: earth, e: 0.1 });
  lockOrbit(sys, b, earth); setTidalLock(sys, b, 'forced', earth);
  const copy = SolarSystem.deserialize(JSON.parse(JSON.stringify(sys.serialize())));
  const c = copy.get('sv');
  assert.ok(c.rails && c.rails.p1 === 'earth' && c.tidal.mode === 'forced' && copy.railed && copy.tidalForced);
});
