// Solar Sandbox 2D — physics simulation.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Builds a planck.js (Box2D-compatible) world from a Contraption + environment,
// steps it with a fixed timestep, and applies the game rules on top:
// motor/thruster controls, breakable connectors, shattering materials,
// challenge objects and a finger "grab" tool.
//
// Stability notes:
//  * Parts joined by rigid Bolts are merged into one compound body. This is
//    far more stable than chains of weld joints.
//  * A fixed 120 Hz step with extra solver iterations keeps long hinge chains
//    (bridges, ropes of parts) calm.

import * as planck from 'planck';
import { getMaterial } from '../data/materials.js';
import { CONNECTOR_TYPES, partLocalPolygon, partShape, partArea } from '../data/partTypes.js';
import { getEnvironment } from '../data/environments.js';
import { terrainFor } from '../data/challenges.js';
import { toWorld, rng } from '../core/math.js';

const { World, Vec2, Circle, Polygon, Chain, RevoluteJoint, WheelJoint, WeldJoint, RopeJoint, DistanceJoint, MouseJoint } = planck;

export const CATEGORY = {
  TERRAIN: 0x0001,
  PART: 0x0002, // player part that ignores other player parts
  PART_SELF: 0x0004, // player part that collides with other self-colliding parts
  OBJECT: 0x0008, // challenge objects (crates, carts...)
  DEBRIS: 0x0010,
};

const MASK = {
  TERRAIN: 0xffff,
  PART: CATEGORY.TERRAIN | CATEGORY.OBJECT,
  PART_SELF: CATEGORY.TERRAIN | CATEGORY.OBJECT | CATEGORY.PART_SELF,
  OBJECT: CATEGORY.TERRAIN | CATEGORY.OBJECT | CATEGORY.PART | CATEGORY.PART_SELF,
  DEBRIS: CATEGORY.TERRAIN,
};

/** Length in meters of one streamed ground chunk in endless worlds. */
const CHUNK = 32;

export const DEFAULT_SETTINGS = {
  breakable: true,
  breakMultiplier: 1,
  hz: 120,
  velocityIterations: 10,
  positionIterations: 6,
  maxSubSteps: 10,
};

/** Union-find used to merge rigidly bolted parts into compound bodies. */
class DisjointSet {
  constructor() { this.parent = new Map(); }
  find(x) {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let r = x;
    while (this.parent.get(r) !== r) r = this.parent.get(r);
    while (this.parent.get(x) !== r) { const n = this.parent.get(x); this.parent.set(x, r); x = n; }
    return r;
  }
  union(a, b) { this.parent.set(this.find(a), this.find(b)); }
}

function relFrame(base, frame) {
  // frame expressed in base's local space
  const c = Math.cos(base.angle), s = Math.sin(base.angle);
  const dx = frame.x - base.x, dy = frame.y - base.y;
  return { x: dx * c + dy * s, y: -dx * s + dy * c, angle: frame.angle - base.angle };
}

function shapeFor(part, rel) {
  if (partShape(part) === 'circle') return new Circle(Vec2(rel.x, rel.y), part.r);
  const poly = partLocalPolygon(part).map((v) => {
    const w = toWorld(rel, v.x, v.y);
    return Vec2(w.x, w.y);
  });
  return new Polygon(poly);
}

export class Simulation {
  /**
   * @param {object} opts
   * @param {import('../model/contraption.js').Contraption} opts.contraption
   * @param {string} opts.environment environment id
   * @param {object} [opts.challenge] challenge definition
   * @param {object} [opts.settings]
   */
  constructor({ contraption, environment = 'meadow', challenge = null, settings = {} }) {
    this.contraption = contraption.clone();
    this.env = getEnvironment(challenge?.environment || environment);
    this.challenge = challenge;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    // Some challenges turn every Bolt into a breakable weld.
    if (challenge?.rules?.bolts === 'breakable') {
      for (const j of this.contraption.joints) if (j.type === 'weld') j.rigid = false;
    }
    this.time = 0;
    this.stepCount = 0;
    this.accumulator = 0;
    this.input = { 1: 0, 2: 0, 3: 0, 4: 0 };
    this.events = [];
    this.parts = new Map(); // partId -> record
    this.joints = new Map(); // jointId -> record
    this.objects = [];
    this.debris = [];
    this.lostParts = new Set();
    this.grabJoint = null;
    this._impactCooldown = 0;
    this._shatterQueue = new Set();
    this._rand = rng(1234);
    this.build();
  }

  // ------------------------------------------------------------------ build
  build() {
    const world = new World({ gravity: Vec2(0, -this.env.gravity) });
    this.world = world;
    this.ground = world.createBody();
    this.terrain = terrainFor(this.env.id, this.challenge);
    this.chunks = new Map();
    for (const poly of this.terrain) {
      // Endless worlds stream their ground in chunks instead (streamTerrain).
      if (poly.heightfield && this.env.endless) continue;
      this.ground.createFixture(new Chain(poly.map((v) => Vec2(v.x, v.y)), true), {
        friction: this.env.friction,
        restitution: 0.05,
        filterCategoryBits: CATEGORY.TERRAIN,
        filterMaskBits: MASK.TERRAIN,
        userData: { kind: 'terrain' },
      });
    }
    this.buildParts();
    this.buildJoints();
    this.buildObjects();
    this.streamTerrain(true);
    world.on('post-solve', (contact, impulse) => this.onPostSolve(contact, impulse));
  }

  buildParts() {
    const c = this.contraption;
    const sets = new DisjointSet();
    for (const p of c.parts) sets.find(p.id);
    for (const j of c.joints) {
      if (j.type === 'weld' && j.rigid !== false && j.a !== null && j.b !== null) sets.union(j.a, j.b);
    }
    const groups = new Map();
    for (const p of c.parts) {
      const root = sets.find(p.id);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(p);
    }
    this.groups = groups;
    // Rigid bolts to the background make the whole group static.
    const pinnedRigid = new Set();
    for (const j of c.joints) {
      if (j.type === 'weld' && j.rigid !== false && (j.a === null || j.b === null)) {
        pinnedRigid.add(sets.find(j.a ?? j.b));
      }
    }
    for (const [root, parts] of groups) {
      const isStatic = parts.some((p) => p.fixed) || pinnedRigid.has(root);
      const base = parts[0];
      const body = this.world.createBody({
        type: isStatic ? 'static' : 'dynamic',
        position: Vec2(base.x, base.y),
        angle: base.angle,
        angularDamping: 0.05,
        linearDamping: 0.0,
      });
      body.setUserData({ kind: 'parts', groupId: root });
      for (const part of parts) {
        const rel = relFrame(base, part);
        const mat = getMaterial(part.material);
        let density = mat.density;
        if (part.type === 'thruster') density = Math.max(density, 0.6);
        const fixture = body.createFixture(shapeFor(part, rel), {
          density,
          friction: mat.friction,
          restitution: mat.restitution,
          filterCategoryBits: part.selfCollide ? CATEGORY.PART_SELF : CATEGORY.PART,
          filterMaskBits: part.selfCollide ? MASK.PART_SELF : MASK.PART,
          userData: { kind: 'part', partId: part.id },
        });
        this.parts.set(part.id, { part, body, rel, fixture, alive: true });
      }
      if (!isStatic && body.getMass() <= 0) body.setMassData({ mass: 0.1, center: Vec2(0, 0), I: 0.01 });
    }
  }

  bodyOf(partId) {
    if (partId === null) return this.ground;
    return this.parts.get(partId)?.body || null;
  }

  breakForceFor(j) {
    if (!this.settings.breakable || j.unbreakable) return Infinity;
    if (j.type === 'weld' && j.rigid !== false) return Infinity;
    const def = CONNECTOR_TYPES[j.type];
    const strengths = [j.a, j.b].filter((id) => id !== null).map((id) => getMaterial(this.parts.get(id)?.part.material).strength);
    const s = strengths.length ? Math.min(...strengths) : 1;
    return def.breakForce * s * this.settings.breakMultiplier;
  }

  buildJoints() {
    const c = this.contraption;
    for (const j of c.joints) {
      if (j.type === 'weld' && j.rigid !== false && j.a !== null && j.b !== null) continue; // merged
      if (j.type === 'weld' && j.rigid !== false) continue; // rigid background bolt -> static body
      const bodyA = this.bodyOf(j.a);
      const bodyB = this.bodyOf(j.b);
      if (!bodyA || !bodyB || bodyA === bodyB) continue;
      const pts = c.jointWorldPoints(j);
      const p1 = Vec2(pts[0].x, pts[0].y);
      let joint = null;
      // A motor's rotor is part b. When b is the background, flip the sign so the
      // part itself still turns in the expected direction.
      const groundSign = j.b === null ? -1 : 1;
      switch (j.type) {
        case 'hinge':
          joint = new RevoluteJoint({}, bodyA, bodyB, p1);
          break;
        case 'motor':
          joint = new RevoluteJoint({ enableMotor: true, maxMotorTorque: j.torque, motorSpeed: 0 }, bodyA, bodyB, p1);
          break;
        case 'weld':
          joint = new WeldJoint({ frequencyHz: 0, dampingRatio: 0 }, bodyA, bodyB, p1);
          break;
        case 'axle': {
          const partA = this.parts.get(j.a)?.part;
          const ang = (partA ? partA.angle : 0) + (j.axis ?? Math.PI / 2);
          joint = new WheelJoint({
            enableMotor: true,
            maxMotorTorque: j.torque,
            motorSpeed: 0,
            frequencyHz: j.frequency,
            dampingRatio: j.damping,
          }, bodyA, bodyB, p1, Vec2(Math.cos(ang), Math.sin(ang)));
          break;
        }
        case 'rope': {
          const p2 = Vec2(pts[1].x, pts[1].y);
          joint = new RopeJoint({
            maxLength: Math.max(0.05, j.length),
            localAnchorA: bodyA.getLocalPoint(p1),
            localAnchorB: bodyB.getLocalPoint(p2),
            bodyA, bodyB,
          });
          break;
        }
        case 'spring': {
          const p2 = Vec2(pts[1].x, pts[1].y);
          joint = new DistanceJoint({ frequencyHz: j.frequency, dampingRatio: j.damping, length: Math.max(0.05, j.length) }, bodyA, bodyB, p1, p2);
          break;
        }
        default:
          continue;
      }
      this.world.createJoint(joint);
      this.joints.set(j.id, {
        def: j,
        joint,
        broken: false,
        breakForce: this.breakForceFor(j),
        load: 0,
        groundSign,
      });
    }
  }

  buildObjects() {
    for (const def of this.challenge?.objects || []) {
      const rec = { id: def.id, def, bodies: [], lost: false, motors: [] };
      const filter = { filterCategoryBits: CATEGORY.OBJECT, filterMaskBits: MASK.OBJECT };
      if (def.type === 'crate') {
        const body = this.world.createDynamicBody({ position: Vec2(def.x, def.y) });
        body.createFixture(new planck.Box(def.w / 2, def.h / 2), { density: def.mass / (def.w * def.h), friction: 0.6, restitution: 0.1, ...filter, userData: { kind: 'object', objectId: def.id } });
        rec.bodies.push({ body, shape: 'box', w: def.w, h: def.h, role: 'crate' });
      } else if (def.type === 'ball') {
        const body = this.world.createDynamicBody({ position: Vec2(def.x, def.y), bullet: true });
        body.createFixture(new Circle(def.r), { density: def.mass / (Math.PI * def.r * def.r), friction: 0.6, restitution: 0.25, ...filter, userData: { kind: 'object', objectId: def.id } });
        rec.bodies.push({ body, shape: 'circle', r: def.r, role: 'ball' });
      } else if (def.type === 'cart') {
        const chassis = this.world.createDynamicBody({ position: Vec2(def.x, def.y) });
        chassis.createFixture(new planck.Box(def.w / 2, def.h / 2), { density: (def.mass * 0.8) / (def.w * def.h), friction: 0.5, ...filter, userData: { kind: 'object', objectId: def.id } });
        rec.bodies.push({ body: chassis, shape: 'box', w: def.w, h: def.h, role: 'chassis' });
        for (const sx of [-1, 1]) {
          const wx = def.x + sx * (def.w / 2 - def.r * 0.9);
          const wy = def.y - def.h / 2;
          const wheel = this.world.createDynamicBody({ position: Vec2(wx, wy) });
          wheel.createFixture(new Circle(def.r), { density: (def.mass * 0.1) / (Math.PI * def.r * def.r), friction: 1.1, ...filter, userData: { kind: 'object', objectId: def.id } });
          const m = this.world.createJoint(new RevoluteJoint({ enableMotor: false, maxMotorTorque: def.mass * 12, motorSpeed: 0 }, chassis, wheel, Vec2(wx, wy)));
          rec.motors.push(m);
          rec.bodies.push({ body: wheel, shape: 'circle', r: def.r, role: 'wheel' });
        }
      }
      this.objects.push(rec);
    }
  }

  // ------------------------------------------------------------------ input
  setInput(channel, value) {
    if (this.input[channel] !== undefined) this.input[channel] = Math.max(-1, Math.min(1, value));
  }

  channelValue(channel) {
    if (channel === 'always') return 1;
    return this.input[channel] || 0;
  }

  /** Channels used by the contraption, with what they drive. */
  usedChannels() {
    const used = new Map();
    const add = (ch, kind) => {
      if (ch === 'always' || !ch) return;
      if (!used.has(ch)) used.set(ch, new Set());
      used.get(ch).add(kind);
    };
    for (const j of this.contraption.joints) if (j.type === 'motor' || j.type === 'axle') add(j.channel, 'motor');
    for (const p of this.contraption.parts) if (p.type === 'thruster') add(p.channel, 'thruster');
    return [...used.entries()].sort().map(([channel, kinds]) => ({ channel, kinds: [...kinds] }));
  }

  // ------------------------------------------------------------------ stepping
  /** Advance by real elapsed time (seconds) using fixed sub-steps. */
  update(dt) {
    const h = 1 / this.settings.hz;
    this.accumulator += Math.min(dt, 0.1);
    let n = 0;
    while (this.accumulator >= h && n < this.settings.maxSubSteps) {
      this.step(h);
      this.accumulator -= h;
      n++;
    }
    if (n === this.settings.maxSubSteps) this.accumulator = 0; // drop time rather than spiral
    return n;
  }

  /** Run the simulation for a number of seconds (used by tests and previews). */
  run(seconds) {
    const h = 1 / this.settings.hz;
    const steps = Math.round(seconds / h);
    for (let i = 0; i < steps; i++) this.step(h);
  }

  // ------------------------------------------------------------ endless ground
  /**
   * Endless worlds: keep ground chunks around everything that moves, and drop
   * chunks far behind. Each chunk is an open chain whose ghost vertices reach
   * into its neighbours, so wheels roll across chunk joins without a bump.
   */
  streamTerrain(force = false) {
    if (!this.env.endless || (!force && this.stepCount % 15 !== 0)) return;
    let lo = Infinity, hi = -Infinity;
    const take = (x) => { if (Number.isFinite(x)) { lo = Math.min(lo, x); hi = Math.max(hi, x); } };
    for (const rec of this.parts.values()) if (rec.alive) take(rec.body.getPosition().x);
    for (const o of this.objects || []) for (const b of o.bodies) take(b.body.getPosition().x);
    if (lo === Infinity) { lo = 0; hi = 0; }
    const size = CHUNK, need0 = Math.floor((lo - 80) / size), need1 = Math.floor((hi + 80) / size);
    for (let i = need0; i <= need1; i++) if (!this.chunks.has(i)) this.addChunk(i);
    for (const [i, fixture] of this.chunks) {
      if (i < need0 - 6 || i > need1 + 6) {
        this.ground.destroyFixture(fixture);
        this.chunks.delete(i);
      }
    }
  }

  addChunk(i) {
    const at = this.env.groundAt;
    const x0 = i * CHUNK, pts = [];
    for (let k = 0; k <= CHUNK; k++) pts.push(Vec2(x0 + k, at(x0 + k)));
    const chain = new Chain(pts, false);
    chain.setPrevVertex(Vec2(x0 - 1, at(x0 - 1)));
    chain.setNextVertex(Vec2(x0 + CHUNK + 1, at(x0 + CHUNK + 1)));
    const fixture = this.ground.createFixture(chain, {
      friction: this.env.friction,
      restitution: 0.05,
      filterCategoryBits: CATEGORY.TERRAIN,
      filterMaskBits: MASK.TERRAIN,
      userData: { kind: 'terrain' },
    });
    this.chunks.set(i, fixture);
  }

  step(h) {
    this.streamTerrain();
    this.applyControls();
    this.applyThrusters();
    this.world.step(h, this.settings.velocityIterations, this.settings.positionIterations);
    this.time += h;
    this.stepCount++;
    if (this._impactCooldown > 0) this._impactCooldown -= h;
    this.checkBreaks(h);
    this.processShatters();
    this.updateObjects();
    this.updateDebris(h);
    this.cullFallen();
  }

  applyControls() {
    for (const rec of this.joints.values()) {
      const j = rec.def;
      if (rec.broken || (j.type !== 'motor' && j.type !== 'axle')) continue;
      const v = this.channelValue(j.channel);
      const joint = rec.joint;
      if (v === 0) {
        if (j.idle === 'free') {
          joint.enableMotor(false);
        } else {
          joint.enableMotor(true);
          joint.setMotorSpeed(0);
        }
        continue;
      }
      // "+" input turns the rotor clockwise (drives a wheel to the right).
      const dir = (j.reverse ? 1 : -1) * rec.groundSign;
      joint.enableMotor(true);
      joint.setMotorSpeed(dir * v * j.speed);
    }
  }

  isThrusterOn(part) {
    return this.channelValue(part.channel) > 0;
  }

  applyThrusters() {
    for (const rec of this.parts.values()) {
      const p = rec.part;
      if (p.type !== 'thruster' || !rec.alive || !this.isThrusterOn(p)) continue;
      const pose = this.partPose(p.id);
      if (!pose) continue;
      // Thrust pushes toward the thruster's nose (local +y).
      const fx = -Math.sin(pose.angle) * p.power;
      const fy = Math.cos(pose.angle) * p.power;
      rec.body.applyForce(Vec2(fx, fy), Vec2(pose.x, pose.y), true);
    }
  }

  checkBreaks(h) {
    const invDt = 1 / h;
    for (const [id, rec] of this.joints) {
      if (rec.broken || rec.breakForce === Infinity) continue;
      let f = rec.joint.getReactionForce(invDt).length();
      if (rec.def.type === 'weld') f += Math.abs(rec.joint.getReactionTorque(invDt)) * 2;
      rec.load = rec.load * 0.6 + f * 0.4;
      if (rec.load > rec.breakForce) this.breakJoint(id);
    }
  }

  breakJoint(id) {
    const rec = this.joints.get(id);
    if (!rec || rec.broken) return;
    const a = rec.joint.getAnchorA();
    this.world.destroyJoint(rec.joint);
    rec.broken = true;
    this.events.push({ type: 'break', jointId: id, x: a.x, y: a.y });
  }

  onPostSolve(contact, impulse) {
    const fa = contact.getFixtureA(), fb = contact.getFixtureB();
    let total = 0;
    for (const v of impulse.normalImpulses) total += v;
    for (const f of [fa, fb]) {
      const ud = f.getUserData();
      if (!ud || ud.kind !== 'part') continue;
      const rec = this.parts.get(ud.partId);
      if (!rec || !rec.alive) continue;
      const mat = getMaterial(rec.part.material);
      if (mat.shatter > 0 && this.settings.breakable) {
        const threshold = mat.shatter * Math.max(0.5, partArea(rec.part));
        if (total > threshold) this._shatterQueue.add(ud.partId);
      }
    }
    if (total > 2 && this._impactCooldown <= 0) {
      const body = fa.getBody();
      const p = body.getPosition();
      this.events.push({ type: 'impact', strength: total, x: p.x, y: p.y });
      this._impactCooldown = 0.05;
    }
  }

  processShatters() {
    if (!this._shatterQueue.size) return;
    for (const partId of this._shatterQueue) this.shatterPart(partId);
    this._shatterQueue.clear();
  }

  shatterPart(partId) {
    const rec = this.parts.get(partId);
    if (!rec || !rec.alive) return;
    const pose = this.partPose(partId);
    const vel = rec.body.getLinearVelocityFromWorldPoint(Vec2(pose.x, pose.y));
    for (const [jid, jr] of this.joints) {
      if (!jr.broken && (jr.def.a === partId || jr.def.b === partId)) this.breakJoint(jid);
    }
    this.removePartFixture(rec);
    this.spawnDebris(rec.part, pose, vel);
    this.events.push({ type: 'shatter', partId, x: pose.x, y: pose.y, material: rec.part.material });
  }

  removePartFixture(rec) {
    rec.alive = false;
    const body = rec.body;
    body.destroyFixture(rec.fixture);
    if (!body.getFixtureList()) {
      this.world.destroyBody(body);
    } else {
      body.resetMassData();
    }
  }

  spawnDebris(part, pose, vel) {
    const mat = getMaterial(part.material);
    const size = partShape(part) === 'circle' ? part.r : Math.min(part.w, part.h, 1.2);
    const count = Math.min(8, 4 + Math.round(partArea(part) * 2));
    for (let i = 0; i < count; i++) {
      if (this.debris.length > 90) {
        const old = this.debris.shift();
        this.world.destroyBody(old.body);
      }
      const r = this._rand;
      const s = size * (0.25 + r() * 0.3);
      const verts = [
        { x: -s * 0.5, y: -s * 0.4 }, { x: s * 0.6, y: -s * 0.3 * r() }, { x: -s * 0.1, y: s * 0.55 },
      ];
      const ox = (r() - 0.5) * (partShape(part) === 'circle' ? part.r : part.w) * 0.8;
      const oy = (r() - 0.5) * (partShape(part) === 'circle' ? part.r : part.h) * 0.8;
      const wp = toWorld(pose, ox, oy);
      const body = this.world.createDynamicBody({ position: Vec2(wp.x, wp.y), angle: r() * 6.28 });
      body.createFixture(new Polygon(verts.map((v) => Vec2(v.x, v.y))), {
        density: mat.density,
        friction: 0.4,
        restitution: 0.2,
        filterCategoryBits: CATEGORY.DEBRIS,
        filterMaskBits: MASK.DEBRIS,
      });
      body.setLinearVelocity(Vec2(vel.x + (r() - 0.5) * 4, vel.y + r() * 3));
      body.setAngularVelocity((r() - 0.5) * 12);
      this.debris.push({ body, verts, material: part.material, life: 4 + r() * 2 });
    }
  }

  updateDebris(h) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= h;
      if (d.life <= 0) {
        this.world.destroyBody(d.body);
        this.debris.splice(i, 1);
      }
    }
  }

  updateObjects() {
    for (const o of this.objects) {
      if (o.def.type === 'cart' && o.motors.length) {
        const go = this.time >= (o.def.delay || 0);
        for (const m of o.motors) {
          m.enableMotor(go);
          m.setMotorSpeed(go ? -o.def.drive : 0);
        }
      }
      if (!o.lost && o.bodies[0].body.getPosition().y < this.env.killY) {
        o.lost = true;
        this.events.push({ type: 'lost', objectId: o.id });
      }
    }
  }

  cullFallen() {
    if (this.stepCount % 30 !== 0) return;
    const killY = this.env.killY;
    const doomed = new Set();
    for (const rec of this.parts.values()) {
      if (rec.alive && rec.body.getPosition().y < killY) doomed.add(rec.body);
    }
    for (const body of doomed) {
      for (const [id, rec] of this.parts) {
        if (rec.body === body && rec.alive) {
          rec.alive = false;
          this.lostParts.add(id);
        }
      }
      for (const jr of this.joints.values()) {
        if (!jr.broken && (jr.joint.getBodyA() === body || jr.joint.getBodyB() === body)) jr.broken = true;
      }
      this.world.destroyBody(body);
    }
  }

  // ------------------------------------------------------------------ grab tool
  /** Start dragging whatever dynamic body is under (x, y). Returns true if grabbed. */
  grab(x, y) {
    this.release();
    const p = Vec2(x, y);
    let hit = null;
    this.world.queryAABB({ lowerBound: Vec2(x - 0.01, y - 0.01), upperBound: Vec2(x + 0.01, y + 0.01) }, (fixture) => {
      const body = fixture.getBody();
      if (body.isDynamic() && fixture.testPoint(p)) {
        const ud = fixture.getUserData();
        if (ud && (ud.kind === 'part' || ud.kind === 'object')) {
          hit = body;
          return false;
        }
      }
      return true;
    });
    if (!hit) return false;
    this.grabJoint = this.world.createJoint(new MouseJoint({
      maxForce: 300 * hit.getMass() + 50,
      frequencyHz: 5,
      dampingRatio: 0.7,
    }, this.ground, hit, p));
    hit.setAwake(true);
    return true;
  }

  drag(x, y) {
    if (this.grabJoint) this.grabJoint.setTarget(Vec2(x, y));
  }

  release() {
    if (this.grabJoint) {
      this.world.destroyJoint(this.grabJoint);
      this.grabJoint = null;
    }
  }

  // ------------------------------------------------------------------ queries
  partPose(partId) {
    const rec = this.parts.get(partId);
    if (!rec || !rec.alive) return null;
    const t = rec.body.getTransform();
    const bp = t.p, ba = rec.body.getAngle();
    const w = toWorld({ x: bp.x, y: bp.y, angle: ba }, rec.rel.x, rec.rel.y);
    return { x: w.x, y: w.y, angle: ba + rec.rel.angle };
  }

  /** World anchor points of a connector (null when broken / not simulated). */
  jointPoints(jointId) {
    const rec = this.joints.get(jointId);
    if (!rec) {
      // Rigid bolts are merged into bodies: compute from the owning part pose.
      const j = this.contraption.getJoint(jointId);
      if (!j || j.type !== 'weld') return null;
      const pose = this.partPose(j.a);
      if (!pose) return null;
      return [toWorld(pose, j.pa.x, j.pa.y)];
    }
    if (rec.broken) return null;
    const a = rec.joint.getAnchorA();
    if (rec.def.type === 'rope' || rec.def.type === 'spring') {
      const b = rec.joint.getAnchorB();
      return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    }
    if (rec.def.type === 'axle') {
      const b = rec.joint.getAnchorB();
      return [{ x: b.x, y: b.y }, { x: a.x, y: a.y }];
    }
    return [{ x: a.x, y: a.y }];
  }

  jointBroken(jointId) {
    return this.joints.get(jointId)?.broken || false;
  }

  /** Normalized load 0..1+ for stress visualization. */
  jointStress(jointId) {
    const rec = this.joints.get(jointId);
    if (!rec || rec.broken || rec.breakForce === Infinity) return 0;
    return rec.load / rec.breakForce;
  }

  objectPoses() {
    return this.objects.map((o) => ({
      id: o.id,
      def: o.def,
      lost: o.lost,
      bodies: o.bodies.map((b) => ({ ...b, x: b.body.getPosition().x, y: b.body.getPosition().y, angle: b.body.getAngle() })),
    }));
  }

  objectPosition(id) {
    const o = this.objects.find((ob) => ob.id === id);
    if (!o) return null;
    const p = o.bodies[0].body.getPosition();
    return { x: p.x, y: p.y, lost: o.lost };
  }

  /** Mass-weighted center of the player's dynamic parts. */
  contraptionCenter() {
    let mx = 0, my = 0, m = 0;
    const seen = new Set();
    for (const rec of this.parts.values()) {
      if (!rec.alive || seen.has(rec.body) || !rec.body.isDynamic()) continue;
      seen.add(rec.body);
      const bm = Math.max(rec.body.getMass(), 0.01);
      const c = rec.body.getWorldCenter();
      mx += c.x * bm; my += c.y * bm; m += bm;
    }
    if (!m) return null;
    return { x: mx / m, y: my / m };
  }

  /** Positions of alive player parts (used by goals). */
  alivePartPositions() {
    const out = [];
    for (const id of this.parts.keys()) {
      const pose = this.partPose(id);
      if (pose) out.push(pose);
    }
    return out;
  }

  /** Average absolute motor speed (rad/s) for audio. */
  motorActivity() {
    let sum = 0, n = 0;
    for (const rec of this.joints.values()) {
      const t = rec.def.type;
      if (rec.broken || (t !== 'motor' && t !== 'axle')) continue;
      const speed = rec.joint.getBodyB().getAngularVelocity() - rec.joint.getBodyA().getAngularVelocity();
      if (rec.joint.isMotorEnabled() && rec.joint.getMotorSpeed() !== 0) {
        sum += Math.abs(speed);
        n++;
      }
    }
    return n ? sum / n : 0;
  }

  thrustActivity() {
    let n = 0;
    for (const rec of this.parts.values()) {
      if (rec.alive && rec.part.type === 'thruster' && this.isThrusterOn(rec.part) && rec.part.power > 0) n++;
    }
    return n;
  }

  /** Kinetic energy of player parts — used by stability tests. */
  kineticEnergy() {
    let e = 0;
    const seen = new Set();
    for (const rec of this.parts.values()) {
      if (!rec.alive || seen.has(rec.body)) continue;
      seen.add(rec.body);
      const v = rec.body.getLinearVelocity();
      const w = rec.body.getAngularVelocity();
      e += 0.5 * rec.body.getMass() * (v.x * v.x + v.y * v.y) + 0.5 * rec.body.getInertia() * w * w;
    }
    return e;
  }

  isFinite() {
    for (const rec of this.parts.values()) {
      if (!rec.alive) continue;
      const p = rec.body.getPosition();
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(rec.body.getAngle())) return false;
    }
    return true;
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  destroy() {
    this.release();
    this.world = null;
    this.parts.clear();
    this.joints.clear();
  }
}
