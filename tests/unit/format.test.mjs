import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Contraption } from '../../src/model/contraption.js';
import { serialize, stringify, parse, FormatError, FORMAT_ID, FORMAT_VERSION, fileNameFor } from '../../src/io/format.js';

function sample() {
  const c = new Contraption();
  const body = c.addPart('beam', 0, 1, { w: 3, material: 'steel' });
  const w1 = c.addPart('wheel', -1.2, 0.6, { r: 0.45 });
  const w2 = c.addPart('wheel', 1.2, 0.6, { r: 0.45 });
  const t = c.addPart('thruster', 0, 1.6, { power: 120, channel: '3', angle: -Math.PI / 2 });
  c.addJoint('axle', body.id, w1.id, { x: -1.2, y: 0.6 }, { frequency: 5 });
  c.addJoint('motor', body.id, w2.id, { x: 1.2, y: 0.6 }, { speed: 12, reverse: true });
  c.addJoint('weld', body.id, t.id, { x: 0, y: 1.3 });
  c.addJoint('spring', null, body.id, { x: 0, y: 5 }, { frequency: 2 }, { x: 0, y: 1 });
  return c;
}

test('serialize writes the documented header', () => {
  const file = serialize(sample(), { name: 'Rover', author: 'WPCons-fan', environment: 'moon' });
  assert.equal(file.format, FORMAT_ID);
  assert.equal(file.version, FORMAT_VERSION);
  assert.equal(file.meta.name, 'Rover');
  assert.equal(file.meta.environment, 'moon');
  assert.equal(file.parts.length, 4);
  assert.equal(file.joints.length, 4);
});

test('round trip preserves parts, connectors and geometry', () => {
  const c = sample();
  const text = stringify(c, { name: 'Rover' });
  const { contraption: c2, meta, warnings } = parse(text);
  assert.deepEqual(warnings, []);
  assert.equal(meta.name, 'Rover');
  assert.equal(c2.parts.length, c.parts.length);
  assert.equal(c2.joints.length, c.joints.length);
  for (let i = 0; i < c.parts.length; i++) {
    const { id: _a, ...p1 } = c.parts[i];
    const { id: _b, ...p2 } = c2.parts[i];
    assert.deepEqual(p2, p1);
  }
  for (let i = 0; i < c.joints.length; i++) {
    const w1 = c.jointWorldPoints(c.joints[i]);
    const w2 = c2.jointWorldPoints(c2.joints[i]);
    for (let k = 0; k < w1.length; k++) {
      assert.ok(Math.abs(w1[k].x - w2[k].x) < 1e-3 && Math.abs(w1[k].y - w2[k].y) < 1e-3);
    }
    assert.equal(c2.joints[i].type, c.joints[i].type);
  }
  assert.equal(c2.joints[1].speed, 12);
  assert.equal(c2.joints[1].reverse, true);
  assert.equal(c2.joints[3].frequency, 2);
  assert.deepEqual(c2.validate(), []);
});

test('parse rejects garbage with friendly errors', () => {
  assert.throws(() => parse('not json'), FormatError);
  assert.throws(() => parse('[]'), FormatError);
  assert.throws(() => parse('{"format":"something-else","parts":[]}'), /not a Solar Sandbox/);
  assert.throws(() => parse({ format: FORMAT_ID, version: 1 }), /no parts/);
});

test('parse skips invalid entries and warns instead of failing', () => {
  const file = {
    format: FORMAT_ID,
    version: 1,
    meta: { name: 'Bad\u0000Name' },
    parts: [
      { id: 1, type: 'beam', x: 0, y: 0, w: 2, h: 0.2, angle: 0, material: 'wood' },
      { id: 2, type: 'teleporter', x: 0, y: 0 },
      { id: 3, type: 'wheel', x: 'NaN', y: 0 },
      { id: 1, type: 'wheel', x: 1, y: 0, r: 99 },
    ],
    joints: [
      { id: 10, type: 'hinge', a: 1, b: null, pa: { x: 0, y: 0 } },
      { id: 11, type: 'hinge', a: 1, b: 77, pa: { x: 0, y: 0 } },
      { id: 12, type: 'warp', a: 1, b: null, pa: { x: 0, y: 0 } },
      { id: 13, type: 'rope', a: 1, b: null, pa: { x: 0, y: 0 } },
    ],
  };
  const { contraption, meta, warnings } = parse(file);
  assert.equal(contraption.parts.length, 2);
  assert.equal(contraption.parts[1].r, 4, 'radius clamped');
  assert.equal(contraption.joints.length, 1);
  assert.equal(meta.name, 'Bad Name');
  assert.ok(warnings.length >= 3);
});

test('files without a version are migrated with a warning', () => {
  const { warnings } = parse({ format: FORMAT_ID, parts: [] });
  assert.ok(warnings.some((w) => /version/.test(w)));
});

test('fileNameFor makes safe names', () => {
  assert.equal(fileNameFor('My Cool Car!!'), 'my-cool-car.solarbox');
  assert.equal(fileNameFor(''), 'contraption.solarbox');
});
