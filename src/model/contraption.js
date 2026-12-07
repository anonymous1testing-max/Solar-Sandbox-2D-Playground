// Solar Sandbox 2D — the contraption data model.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Pure data + editing operations. No DOM and no physics here, so it can be unit
// tested in Node and serialized directly to the .solarbox file format.
//
// Part:  { id, type, x, y, angle, material, fixed, selfCollide, ...type props }
// Joint: { id, type, a, b, pa:{x,y}, pb?:{x,y}, ...type props }
//   a / b are part ids, or null meaning "the background / ground".
//   pa is local to part a (world coordinates when a is null).
//   pb (two-point connectors only) is local to part b (world when b is null).

import { PART_TYPES, CONNECTOR_TYPES, partLocalPolygon, partShape, partRadius, partSnapPoints } from '../data/partTypes.js';
import { MATERIALS } from '../data/materials.js';
import { clamp, toWorld, toLocal, pointInPolygon, dist, distToSegment, normAngle, round } from '../core/math.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

export class Contraption {
  constructor(data) {
    this.parts = [];
    this.joints = [];
    this.nextId = 1;
    if (data) this.load(data);
  }

  load(data) {
    this.parts = clone(data.parts || []);
    this.joints = clone(data.joints || []);
    const maxId = Math.max(0, ...this.parts.map((p) => p.id), ...this.joints.map((j) => j.id));
    this.nextId = Math.max(data.nextId || 1, maxId + 1);
    return this;
  }

  toJSON() {
    return { parts: clone(this.parts), joints: clone(this.joints), nextId: this.nextId };
  }

  clone() {
    return new Contraption(this.toJSON());
  }

  isEmpty() {
    return this.parts.length === 0;
  }

  // ---------------------------------------------------------------- lookup
  getPart(id) {
    return this.parts.find((p) => p.id === id) || null;
  }

  getJoint(id) {
    return this.joints.find((j) => j.id === id) || null;
  }

  jointsOfPart(id) {
    return this.joints.filter((j) => j.a === id || j.b === id);
  }

  // ---------------------------------------------------------------- parts
  addPart(type, x, y, props = {}) {
    const def = PART_TYPES[type];
    if (!def) throw new Error(`Unknown part type: ${type}`);
    const part = {
      id: this.nextId++,
      type,
      x: round(x),
      y: round(y),
      angle: 0,
      fixed: false,
      selfCollide: false,
      ...clone(def.defaults),
    };
    this.parts.push(part);
    this.updatePart(part.id, props);
    return part;
  }

  /** Apply property changes with validation and clamping. Returns the part. */
  updatePart(id, patch) {
    const part = this.getPart(id);
    if (!part) return null;
    const def = PART_TYPES[part.type];
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'id' || key === 'type') continue;
      if (key === 'material') {
        if (MATERIALS[value]) part.material = value;
        continue;
      }
      if (key === 'angle') {
        part.angle = round(normAngle(Number(value) || 0), 5);
        continue;
      }
      if (key === 'channel') {
        part.channel = String(value);
        continue;
      }
      if (typeof value === 'boolean') {
        part[key] = value;
        continue;
      }
      if (typeof value === 'number' && Number.isFinite(value)) {
        const lim = def.limits?.[key];
        part[key] = round(lim ? clamp(value, lim[0], lim[1]) : value);
      }
    }
    return part;
  }

  /** Move parts by an offset. Joints follow automatically (they are part-local). */
  moveParts(ids, dx, dy) {
    const set = new Set(ids);
    for (const p of this.parts) {
      if (set.has(p.id)) {
        p.x = round(p.x + dx);
        p.y = round(p.y + dy);
      }
    }
    // Background anchors of joints whose part moved stay where they are.
  }

  /** Rotate parts around a pivot (defaults to their combined center). */
  rotateParts(ids, dAngle, cx, cy) {
    const parts = ids.map((id) => this.getPart(id)).filter(Boolean);
    if (!parts.length) return;
    if (cx === undefined) {
      const c = this.centerOf(ids);
      cx = c.x; cy = c.y;
    }
    const c = Math.cos(dAngle), s = Math.sin(dAngle);
    for (const p of parts) {
      const dx = p.x - cx, dy = p.y - cy;
      p.x = round(cx + dx * c - dy * s);
      p.y = round(cy + dx * s + dy * c);
      p.angle = round(normAngle(p.angle + dAngle), 5);
    }
  }

  /** Set absolute rotation of a single part around its own center. */
  setAngle(id, angle) {
    return this.updatePart(id, { angle });
  }

  removeParts(ids) {
    const set = new Set(ids);
    this.parts = this.parts.filter((p) => !set.has(p.id));
    this.joints = this.joints.filter((j) => !set.has(j.a) && !set.has(j.b));
  }

  /**
   * Duplicate parts (and the connectors between them). Connectors to parts
   * outside the selection are not copied. Returns the new part ids.
   */
  duplicate(ids, dx = 0.5, dy = -0.5) {
    const map = new Map();
    for (const id of ids) {
      const src = this.getPart(id);
      if (!src) continue;
      const copy = { ...clone(src), id: this.nextId++, x: round(src.x + dx), y: round(src.y + dy) };
      map.set(id, copy.id);
      this.parts.push(copy);
    }
    const mapEnd = (e) => (e === null ? null : map.has(e) ? map.get(e) : undefined);
    for (const j of [...this.joints]) {
      const na = mapEnd(j.a), nb = mapEnd(j.b);
      if (na === undefined || nb === undefined || (na === null && nb === null)) continue;
      const copy = { ...clone(j), id: this.nextId++, a: na, b: nb };
      // Background ends of two-point connectors are stored in world space: shift them too.
      if (copy.pb) {
        if (na === null) copy.pa = { x: round(copy.pa.x + dx), y: round(copy.pa.y + dy) };
        if (nb === null) copy.pb = { x: round(copy.pb.x + dx), y: round(copy.pb.y + dy) };
      }
      this.joints.push(copy);
    }
    return [...map.values()];
  }

  /** Change draw order. */
  bringToFront(id) {
    const i = this.parts.findIndex((p) => p.id === id);
    if (i >= 0) this.parts.push(this.parts.splice(i, 1)[0]);
  }

  sendToBack(id) {
    const i = this.parts.findIndex((p) => p.id === id);
    if (i >= 0) this.parts.unshift(this.parts.splice(i, 1)[0]);
  }

  // ---------------------------------------------------------------- joints
  /**
   * Add a connector.
   *  one-point types: addJoint(type, a, b, {x, y}, props)
   *  two-point types: addJoint(type, a, b, {x, y}, props, {x2, y2})
   * Points are given in world space and converted to part-local anchors.
   */
  addJoint(type, a, b, p1, props = {}, p2 = null) {
    const def = CONNECTOR_TYPES[type];
    if (!def) throw new Error(`Unknown connector type: ${type}`);
    if (a !== null && !this.getPart(a)) throw new Error(`Part ${a} not found`);
    if (b !== null && !this.getPart(b)) throw new Error(`Part ${b} not found`);
    if (def.points === 1 && a === null && b === null) throw new Error('Connector needs at least one part');
    if (a !== null && a === b) throw new Error('Cannot connect a part to itself');
    if (def.points === 2 && !p2) throw new Error(`${type} needs two points`);
    if (def.points === 2 && a === null && b === null) throw new Error('Connector needs at least one part');

    // One-point connectors always keep their anchor on part `a`.
    if (def.points === 1 && a === null) { a = b; b = null; }
    const joint = { id: this.nextId++, type, a, b, ...clone(def.defaults) };
    joint.pa = this.worldToAnchor(a, p1.x, p1.y);
    if (def.points === 2) {
      joint.pb = this.worldToAnchor(b, p2.x, p2.y);
      const len = dist(p1.x, p1.y, p2.x, p2.y);
      if (type === 'rope' || type === 'spring') joint.length = round(Math.max(0.1, len));
    }
    if (type === 'axle' && a !== null && props.axis === undefined) {
      joint.axis = Math.PI / 2; // perpendicular to the chassis, "up" in its frame
    }
    this.joints.push(joint);
    this.updateJoint(joint.id, props);
    return joint;
  }

  updateJoint(id, patch) {
    const j = this.getJoint(id);
    if (!j) return null;
    const def = CONNECTOR_TYPES[j.type];
    for (const [key, value] of Object.entries(patch)) {
      if (['id', 'type', 'a', 'b', 'pa', 'pb'].includes(key)) continue;
      if (key === 'channel' || key === 'idle') {
        j[key] = String(value);
        continue;
      }
      if (typeof value === 'boolean') {
        j[key] = value;
        continue;
      }
      if (typeof value === 'number' && Number.isFinite(value)) {
        const lim = def.limits?.[key];
        j[key] = round(lim ? clamp(value, lim[0], lim[1]) : value);
      }
    }
    return j;
  }

  removeJoint(id) {
    this.joints = this.joints.filter((j) => j.id !== id);
  }

  worldToAnchor(partId, wx, wy) {
    if (partId === null) return { x: round(wx), y: round(wy) };
    const p = this.getPart(partId);
    const l = toLocal(p, wx, wy);
    return { x: round(l.x), y: round(l.y) };
  }

  anchorToWorld(partId, anchor) {
    if (partId === null) return { x: anchor.x, y: anchor.y };
    const p = this.getPart(partId);
    if (!p) return { x: anchor.x, y: anchor.y };
    return toWorld(p, anchor.x, anchor.y);
  }

  /** World positions of a joint's anchor(s). */
  jointWorldPoints(j) {
    if (j.pb) {
      return [this.anchorToWorld(j.a, j.pa), this.anchorToWorld(j.b, j.pb)];
    }
    return [this.anchorToWorld(j.a, j.pa)];
  }

  // ---------------------------------------------------------------- geometry
  partWorldPolygon(part) {
    const local = partLocalPolygon(part);
    if (!local) return null;
    return local.map((v) => toWorld(part, v.x, v.y));
  }

  partContains(part, x, y, pad = 0) {
    if (partShape(part) === 'circle') return dist(part.x, part.y, x, y) <= part.r + pad;
    const l = toLocal(part, x, y);
    if (partShape(part) === 'box') {
      return Math.abs(l.x) <= part.w / 2 + pad && Math.abs(l.y) <= part.h / 2 + pad;
    }
    const poly = partLocalPolygon(part);
    if (pointInPolygon(l.x, l.y, poly)) return true;
    if (pad > 0) {
      for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
        if (distToSegment(l.x, l.y, poly[k].x, poly[k].y, poly[i].x, poly[i].y) <= pad) return true;
      }
    }
    return false;
  }

  /** Parts under a point, topmost (last drawn) first. */
  partsAt(x, y, pad = 0) {
    const hits = [];
    for (let i = this.parts.length - 1; i >= 0; i--) {
      if (this.partContains(this.parts[i], x, y, pad)) hits.push(this.parts[i]);
    }
    return hits;
  }

  /** Nearest connector within tolerance of a point. */
  jointAt(x, y, tol) {
    let best = null, bestD = tol;
    for (const j of this.joints) {
      const pts = this.jointWorldPoints(j);
      for (const p of pts) {
        const d = dist(p.x, p.y, x, y);
        if (d <= bestD) { best = j; bestD = d; }
      }
      if (pts.length === 2 && !best) {
        const d = distToSegment(x, y, pts[0].x, pts[0].y, pts[1].x, pts[1].y);
        if (d <= tol * 0.5) { best = j; bestD = d; }
      }
    }
    return best;
  }

  /** Snap a world point to the nearest attractive anchor on the given parts. */
  snapAnchor(x, y, parts, radius) {
    let best = null, bestD = radius;
    for (const p of parts) {
      for (const sp of partSnapPoints(p)) {
        const w = toWorld(p, sp.x, sp.y);
        const d = dist(w.x, w.y, x, y);
        if (d < bestD) { best = w; bestD = d; }
      }
    }
    return best ? { x: round(best.x), y: round(best.y) } : { x, y };
  }

  partAABB(part) {
    if (partShape(part) === 'circle') {
      return { x0: part.x - part.r, y0: part.y - part.r, x1: part.x + part.r, y1: part.y + part.r };
    }
    const poly = this.partWorldPolygon(part);
    const xs = poly.map((v) => v.x), ys = poly.map((v) => v.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }

  bounds(ids = null) {
    const parts = ids ? ids.map((id) => this.getPart(id)).filter(Boolean) : this.parts;
    if (!parts.length) return null;
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const p of parts) {
      const a = this.partAABB(p);
      b.x0 = Math.min(b.x0, a.x0); b.y0 = Math.min(b.y0, a.y0);
      b.x1 = Math.max(b.x1, a.x1); b.y1 = Math.max(b.y1, a.y1);
    }
    return b;
  }

  centerOf(ids) {
    const b = this.bounds(ids);
    if (!b) return { x: 0, y: 0 };
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  }

  /** All parts connected to `id` through connectors (including itself). */
  connectedGroup(id) {
    const seen = new Set([id]);
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop();
      for (const j of this.joints) {
        if (j.a === null || j.b === null) continue;
        const other = j.a === cur ? j.b : j.b === cur ? j.a : null;
        if (other !== null && !seen.has(other)) {
          seen.add(other);
          stack.push(other);
        }
      }
    }
    return [...seen];
  }

  /** Quick checks used before a test run. Returns a list of human-readable problems. */
  validate() {
    const problems = [];
    const ids = new Set();
    for (const p of this.parts) {
      if (ids.has(p.id)) problems.push(`Duplicate id ${p.id}`);
      ids.add(p.id);
      if (!PART_TYPES[p.type]) problems.push(`Unknown part type ${p.type}`);
    }
    for (const j of this.joints) {
      if (j.a !== null && !ids.has(j.a)) problems.push(`Connector ${j.id} refers to missing part ${j.a}`);
      if (j.b !== null && !ids.has(j.b)) problems.push(`Connector ${j.id} refers to missing part ${j.b}`);
    }
    return problems;
  }

  /** Total mass estimate (kg), handy for the UI. */
  totalMass() {
    let m = 0;
    for (const p of this.parts) {
      const area = partShape(p) === 'circle' ? Math.PI * p.r * p.r : partShape(p) === 'wedge' ? p.w * p.h / 2 : p.w * p.h;
      m += area * (MATERIALS[p.material]?.density || 1);
    }
    return m;
  }

  radiusOf(part) {
    return partRadius(part);
  }
}
