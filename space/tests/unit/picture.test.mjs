import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, analysePicture, conditionsFor, landRefFrom, refArrays, refHeight } from '../../src/world/picture.js';
import { SolarSystem } from '../../src/physics/system.js';
import { Surface } from '../../src/world/terrain.js';

// A 128×64 map painted pixel by pixel: f(lonDeg, latDeg) -> [r, g, b].
function paint(f, w = 128, h = 64) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const lon = ((i + 0.5) / w) * 360 - 180, lat = 90 - ((j + 0.5) / h) * 180;
    const c = f(lon, lat), k = (j * w + i) * 4;
    px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255;
  }
  return px;
}
// Blue sea, one green continent from 0° to 90° E between 40° S and 40° N with a
// bright (high) middle, white poles.
const earthish = (lon, lat) => (Math.abs(lat) > 75 ? [235, 238, 240]
  : lon > 0 && lon < 90 && Math.abs(lat) < 40 ? (Math.abs(lon - 45) < 12 && Math.abs(lat) < 12 ? [150, 170, 110] : [60, 120, 50])
    : [20, 50, 130]);

test('pixels are read like Globe Playground: blue is sea, bright grey is ice, the rest is land', () => {
  assert.equal(classify(20, 50, 130), 'water');
  assert.equal(classify(235, 238, 240), 'ice');
  assert.equal(classify(60, 120, 50), 'land');
  assert.equal(classify(190, 90, 50), 'land');
});

test('an Earth-like map gets seas, Earth air and clouds; a grey one gets none and craters', () => {
  const st = analysePicture(paint(earthish), 128, 64);
  assert.ok(st.water > 0.6 && st.water < 0.85, `water ${st.water}`);
  assert.ok(st.ice > 0.01 && st.green > 0.1, JSON.stringify(st));
  const c = conditionsFor(st);
  assert.equal(c.kind, 'earth');
  assert.ok(c.ocean && c.bar === 1 && c.cloudCover > 0.2 && c.target === 288);
  const moon = conditionsFor(analysePicture(paint(() => [128, 126, 124]), 128, 64));
  assert.ok(moon.kind === 'barren' && !moon.ocean && moon.bar === 0 && moon.craters > 1);
  const mars = conditionsFor(analysePicture(paint((lon) => (lon < 0 ? [190, 95, 55] : [160, 90, 60])), 128, 64));
  assert.ok(mars.kind === 'desert' && !mars.ocean && mars.bar < 0.05, JSON.stringify(mars));
  const io = conditionsFor(analysePicture(paint((lon, lat) => (Math.sin(lon / 9) * Math.cos(lat / 7) > 0.6 ? [255, 120, 20] : [25, 20, 18])), 128, 64));
  assert.equal(io.kind, 'lava');
});

test('"Generate from picture": the generated world has the picture\'s continent and seas, walkable ground included', () => {
  const ref = landRefFrom(paint(earthish), 128, 64);
  const d = refArrays(ref);
  const at = (lonDeg, latDeg) => {
    const lo = (lonDeg * Math.PI) / 180, la = (latDeg * Math.PI) / 180;
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  };
  assert.ok(refHeight(d, ...at(45, 0)) > refHeight(d, ...at(20, 25)), 'bright middle is higher');
  assert.ok(refHeight(d, ...at(20, 25)) > 0 && refHeight(d, ...at(-90, 0)) < 0);
  // It saves as plain text and comes back the same.
  assert.deepEqual(refArrays(JSON.parse(JSON.stringify(ref))).hgt, d.hgt);
  const sys = SolarSystem.real();
  const earth = sys.get('earth');
  const w = { ...earth, id: 'pic', look: null, custom: true, landRef: ref, ocean: true, craters: 0 };
  const s = new Surface(w);
  let landOk = 0, seaOk = 0, n = 0;
  for (let lon = -175; lon < 180; lon += 5) {
    const inLand = lon > 8 && lon < 82, inSea = lon < -8 || lon > 98;
    const hgt = s.large(...at(lon, 0));
    if (inLand) { n++; if (hgt > 0) landOk++; }
    if (inSea) { n++; if (hgt < 0) seaOk++; }
    // The ground you walk on is the same land.
    if (lon > 15 && lon < 75) assert.ok(s.heightAt((lon * Math.PI) / 180, 1e4) > -200, `walk ${lon}`);
  }
  assert.ok(landOk + seaOk >= n - 1, `${landOk}+${seaOk} of ${n}`);
});
