import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Contraption } from '../../src/model/contraption.js';
import { History } from '../../src/model/history.js';
import { partLocalPolygon, partSnapPoints, PART_TYPE_IDS } from '../../src/data/partTypes.js';
import { normAngle, pointInPolygon, toLocal, toWorld, polygonArea } from '../../src/core/math.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('math: frames round-trip and angles normalize', () => {
  const f = { x: 3, y: -2, angle: 0.7 };
  const w = toWorld(f, 1.5, 0.25);
  const l = toLocal(f, w.x, w.y);
  close(l.x, 1.5); close(l.y, 0.25);
  close(normAngle(Math.PI * 3), Math.PI);
  close(normAngle(-Math.PI * 1.5), Math.PI / 2);
  assert.ok(pointInPolygon(0, 0, [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 0, y: 1 }]));
  assert.ok(!pointInPolygon(2, 0, [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 0, y: 1 }]));
});

test('every part type has a counter-clockwise outline or is a circle', () => {
  const c = new Contraption();
  for (const type of PART_TYPE_IDS) {
    const p = c.addPart(type, 0, 0);
    const poly = partLocalPolygon(p);
    if (poly) assert.ok(polygonArea(poly) > 0, `${type} polygon must be CCW`);
    else assert.ok(p.r > 0);
  }
  const wedge = c.addPart('wedge', 0, 0, { flip: true });
  assert.ok(polygonArea(partLocalPolygon(wedge)) > 0);
});

test('addPart applies defaults and clamps limits', () => {
  const c = new Contraption();
  const b = c.addPart('beam', 1, 2, { w: 999, material: 'steel', angle: 7 });
  assert.equal(b.w, 16);
  assert.equal(b.material, 'steel');
  assert.ok(b.angle <= Math.PI && b.angle > -Math.PI);
  const w = c.addPart('wheel', 0, 0, { material: 'not-a-material', r: -4 });
  assert.equal(w.material, 'rubber');
  assert.equal(w.r, 0.1);
  assert.notEqual(b.id, w.id);
});

test('hit testing: box, circle, rotated beam, wedge', () => {
  const c = new Contraption();
  const beam = c.addPart('beam', 0, 0, { w: 4, h: 0.2, angle: Math.PI / 2 });
  assert.ok(c.partContains(beam, 0, 1.9));
  assert.ok(!c.partContains(beam, 1.9, 0));
  const wheel = c.addPart('wheel', 5, 0, { r: 1 });
  assert.ok(c.partContains(wheel, 5.7, 0.7));
  assert.ok(!c.partContains(wheel, 5.8, 0.8));
  const wedge = c.addPart('wedge', 10, 0, { w: 2, h: 2 });
  assert.ok(c.partContains(wedge, 9.2, -0.5));
  assert.ok(!c.partContains(wedge, 10.8, 0.8));
  // topmost first
  const top = c.addPart('block', 0, 0, { w: 1, h: 1 });
  assert.equal(c.partsAt(0, 0)[0].id, top.id);
});

test('joints are part-local and follow parts when moved/rotated', () => {
  const c = new Contraption();
  const body = c.addPart('beam', 0, 0, { w: 3 });
  const wheel = c.addPart('wheel', 1.4, 0);
  const m = c.addJoint('motor', body.id, wheel.id, { x: 1.4, y: 0 });
  c.moveParts([body.id, wheel.id], 2, 1);
  let [p] = c.jointWorldPoints(m);
  close(p.x, 3.4); close(p.y, 1);
  c.rotateParts([body.id, wheel.id], Math.PI / 2, 2, 1);
  [p] = c.jointWorldPoints(m);
  close(p.x, 2, 1e-3); close(p.y, 2.4, 1e-3);
  close(wheel.x, 2, 1e-3); close(wheel.y, 2.4, 1e-3);
});

test('one-point connector with only a background end is anchored on the part', () => {
  const c = new Contraption();
  const p = c.addPart('beam', 0, 0);
  const j = c.addJoint('hinge', null, p.id, { x: 0.5, y: 0 });
  assert.equal(j.a, p.id);
  assert.equal(j.b, null);
  c.moveParts([p.id], 1, 0);
  close(c.jointWorldPoints(j)[0].x, 1.5);
});

test('two-point connectors measure their length and validate ends', () => {
  const c = new Contraption();
  const a = c.addPart('block', 0, 0);
  const b = c.addPart('block', 3, 4);
  const rope = c.addJoint('rope', a.id, b.id, { x: 0, y: 0 }, {}, { x: 3, y: 4 });
  close(rope.length, 5);
  const pin = c.addJoint('spring', null, b.id, { x: 3, y: 8 }, {}, { x: 3, y: 4 });
  close(pin.length, 4);
  assert.deepEqual(pin.pa, { x: 3, y: 8 });
  assert.throws(() => c.addJoint('rope', a.id, a.id, { x: 0, y: 0 }, {}, { x: 1, y: 1 }));
  assert.throws(() => c.addJoint('hinge', 999, null, { x: 0, y: 0 }));
  assert.throws(() => c.addJoint('rope', a.id, b.id, { x: 0, y: 0 }));
});

test('removing parts removes their connectors', () => {
  const c = new Contraption();
  const a = c.addPart('beam', 0, 0);
  const b = c.addPart('beam', 1, 0);
  const d = c.addPart('beam', 2, 0);
  c.addJoint('hinge', a.id, b.id, { x: 0.5, y: 0 });
  c.addJoint('weld', b.id, d.id, { x: 1.5, y: 0 });
  c.removeParts([b.id]);
  assert.equal(c.parts.length, 2);
  assert.equal(c.joints.length, 0);
  assert.deepEqual(c.validate(), []);
});

test('duplicate copies internal connectors only and shifts background anchors', () => {
  const c = new Contraption();
  const a = c.addPart('beam', 0, 0);
  const b = c.addPart('wheel', 1, 0);
  const outside = c.addPart('block', 5, 0);
  c.addJoint('motor', a.id, b.id, { x: 1, y: 0 });
  c.addJoint('rope', a.id, outside.id, { x: 0, y: 0 }, {}, { x: 5, y: 0 });
  c.addJoint('rope', null, a.id, { x: 0, y: 5 }, {}, { x: 0, y: 0 });
  const ids = c.duplicate([a.id, b.id], 0, 3);
  assert.equal(ids.length, 2);
  assert.equal(c.parts.length, 5);
  // motor + background rope copied, rope to `outside` not copied
  assert.equal(c.joints.length, 5);
  const bgCopy = c.joints[c.joints.length - 1];
  assert.deepEqual(bgCopy.pa, { x: 0, y: 8 });
  assert.deepEqual(c.validate(), []);
});

test('connectedGroup follows connectors', () => {
  const c = new Contraption();
  const a = c.addPart('beam', 0, 0);
  const b = c.addPart('beam', 1, 0);
  const d = c.addPart('beam', 5, 0);
  c.addJoint('hinge', a.id, b.id, { x: 0.5, y: 0 });
  c.addJoint('hinge', d.id, null, { x: 5, y: 0 });
  assert.deepEqual(c.connectedGroup(a.id).sort(), [a.id, b.id].sort());
  assert.deepEqual(c.connectedGroup(d.id), [d.id]);
});

test('snapAnchor prefers wheel centers and beam ends', () => {
  const c = new Contraption();
  const beam = c.addPart('beam', 0, 0, { w: 2, h: 0.2 });
  const s = c.snapAnchor(0.85, 0.05, [beam], 0.3);
  close(s.x, 0.9); close(s.y, 0);
  const far = c.snapAnchor(0.45, 0.05, [beam], 0.3);
  close(far.x, 0.45);
  assert.equal(partSnapPoints(beam).length, 3);
});

test('history undo/redo restores snapshots', () => {
  const c = new Contraption();
  const h = new History();
  h.push(c.toJSON());
  c.addPart('beam', 0, 0);
  h.push(c.toJSON());
  c.addPart('wheel', 1, 0);
  assert.equal(c.parts.length, 2);
  c.load(h.undo(c.toJSON()));
  assert.equal(c.parts.length, 1);
  c.load(h.undo(c.toJSON()));
  assert.equal(c.parts.length, 0);
  assert.equal(h.undo(c.toJSON()), null);
  c.load(h.redo(c.toJSON()));
  c.load(h.redo(c.toJSON()));
  assert.equal(c.parts.length, 2);
  assert.ok(!h.canRedo());
});
