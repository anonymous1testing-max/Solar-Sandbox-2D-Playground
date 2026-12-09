// Solar Sandbox: Space — game state, time, camera following and touch input.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { SolarSystem, makeBody } from './physics/system.js';
import { Explorer, surfaceOf } from './physics/explorer.js';
import { Camera } from './render/camera.js';
import { Scene } from './render/scene.js';
import { hasSolidSurface, atmosphereTop } from './world/terrain.js';
import { AU, clamp, TAU, wrapAngle } from './core/units.js';

export const WARPS = [1, 10, 100, 1000, 1e4, 1e5, 1e6, 3e6, 1e7];
export const EPOCH = Date.UTC(2000, 0, 1, 12, 0, 0); // J2000
const MAX_STEPS = 1500; // N-body steps per frame

export class Game {
  constructor(glCanvas, canvas) {
    this.canvas = canvas;
    this.camera = new Camera();
    this.scene = new Scene(glCanvas, canvas, this.camera);
    this.warpIndex = 0;
    this.paused = false;
    this.follow = null; // { type: 'body', body } | { type: 'explorer' } | null
    // Playing as the astronaut: his controls stay up even if you pan away.
    this.astroFocus = false;
    this.effectiveWarp = 1;
    this.listeners = new Set();
    this.slowLow = localStorage.getItem('solarspace.slowLow') === '1';
    this.throwMode = ['sling', 'look'].includes(localStorage.getItem('solarspace.throwMode')) ? localStorage.getItem('solarspace.throwMode') : 'throw';
    this.lastSimDt = 0;
    this.tilt = (62 * Math.PI) / 180; // view the system from a little above the orbital plane
    this.placing = null; // creation in progress (set by the UI)
    this.viewLift = 0; // px: keep a followed body above a bottom panel
    this.fps = 60;
    this.reset();
    this.bindInput();
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data) { for (const fn of this.listeners) fn(type, data); }

  /** Back to the real Solar System with the astronaut standing on Earth. */
  reset() {
    this.sys = SolarSystem.real();
    this.explorer = new Explorer(this.sys);
    const earth = this.sys.get('earth');
    // Stand where the Sun is up in the morning sky.
    const sun = this.sys.get('sun');
    const toSun = Math.atan2(sun.y - earth.y, sun.x - earth.x);
    this.explorer.land(earth, wrapAngle(toSun + 0.5 - this.sys.planarAngle(earth)));
    this.hier = this.sys.hierarchy();
    this.scene.selected = null;
    this.camera.setCentre(earth);
    this.camera.scale = 1e-4;
    this.camera.rot = 0;
    this.camera.tilt = this.tilt;
    this.followBody(earth, false);
    this.emit('reset');
  }

  get warp() { return this.paused ? 0 : WARPS[this.warpIndex]; }

  setWarp(i) {
    this.warpIndex = clamp(i, 0, WARPS.length - 1);
    this.emit('warp');
  }

  togglePause() {
    this.paused = !this.paused;
    this.emit('warp');
  }

  date() {
    return new Date(EPOCH + this.sys.t * 1000);
  }

  // ---- camera ---------------------------------------------------------

  followBody(body, zoom = true) {
    this.follow = { type: 'body', body };
    this.astroFocus = false;
    this.camera.rebase(body);
    this.zoomTarget = zoom ? this.niceScaleFor(body) : null;
    this.emit('follow');
    this.select(body);
  }

  followExplorer(zoom = true) {
    this.follow = { type: 'explorer' };
    this.astroFocus = true;
    this.camTarget = null;
    this.camera.rebase(this.explorer.home);
    this.zoomTarget = zoom ? 60 : null; // px per metre: the astronaut ~100 px tall
    this.emit('follow');
  }

  /** A zoom that shows the body nicely, with its moons if it has any. */
  niceScaleFor(b) {
    const cam = this.camera;
    const minDim = Math.min(cam.w, cam.h);
    if (b.kind === 'star') return minDim / (2.4 * 1.6 * AU); // inner planets
    return (minDim * 0.32) / (b.radius * (b.rings ? b.rings.outer : 1));
  }

  updateCamera(dtReal) {
    const cam = this.camera;
    const ex = this.explorer;
    let rotTarget = 0;
    if (this.follow?.type === 'body') {
      const b = this.follow.body;
      if (!b.alive) { this.follow = null; }
      else {
        cam.rebase(b);
        const k = 1 - Math.exp(-dtReal * 8);
        // viewLift: show the body this many px above the centre (a panel
        // covers the bottom of the screen).
        const lift = (this.viewLift || 0) / (cam.scale * Math.max(0.05, Math.cos(cam.tilt)));
        const tx = lift * Math.sin(cam.rot), ty = -lift * Math.cos(cam.rot);
        cam.ox += (tx - cam.ox) * k; cam.oy += (ty - cam.oy) * k;
      }
    } else if (this.follow?.type === 'explorer' && ex.home && this.holding) {
      // Hold still while the astronaut is in your hand.
      cam.rebase(ex.home);
      rotTarget = cam.rot;
    } else if (this.follow?.type === 'explorer' && ex.home) {
      cam.rebase(ex.home);
      const [ux, uy] = ex.up();
      const lift = 0.9; // centre on the astronaut's chest
      const tx = ex.px + ux * lift, ty = ex.py + uy * lift;
      // Move with the target (the ground turns at hundreds of m/s), then
      // ease out any remaining gap.
      const prev = this.camTarget;
      if (prev && prev.home === ex.home) { cam.ox += tx - prev.x; cam.oy += ty - prev.y; }
      this.camTarget = { home: ex.home, x: tx, y: ty };
      const k = 1 - Math.exp(-dtReal * 10);
      if (Math.hypot(cam.ox - tx, cam.oy - ty) * cam.scale > cam.w * 3) { cam.ox = tx; cam.oy = ty; }
      else { cam.ox += (tx - cam.ox) * k; cam.oy += (ty - cam.oy) * k; }
      // Keep local "up" pointing up the screen while the world is big.
      if (ex.home.radius * cam.scale > cam.h * 0.4) rotTarget = ex.theta - Math.PI / 2;
    }
    if (this.flyTo && !this.follow) this.stepFlyTo(dtReal);
    else if (!this.follow && !this.holding) this.trackFreeCamera();
    if (this.follow) {
      const d = wrapAngle(rotTarget - cam.rot);
      cam.rot = wrapAngle(cam.rot + d * (1 - Math.exp(-dtReal * 6)));
      const tiltTarget = this.follow.type === 'explorer' ? 0 : this.tilt || 0;
      cam.tilt += (tiltTarget - cam.tilt) * (1 - Math.exp(-dtReal * 5));
    }
    if (this.zoomTarget) {
      const k = 1 - Math.exp(-dtReal * 3.5);
      const l = Math.log(cam.scale) + (Math.log(this.zoomTarget) - Math.log(cam.scale)) * k;
      cam.scale = Math.exp(l);
      if (Math.abs(Math.log(cam.scale / this.zoomTarget)) < 0.01) { cam.scale = this.zoomTarget; this.zoomTarget = null; }
    }
  }

  /**
   * A free (panned) camera rides along with the world it is looking at: it
   * moves with whichever body's sphere of influence holds the centre of the
   * screen, and close to a world it also turns with the ground, so the
   * surface stays put under you. Farther out the turning fades away and the
   * world is seen spinning and moving normally.
   */
  trackFreeCamera() {
    const cam = this.camera;
    const [cx, cy] = cam.toWorld(cam.w / 2, cam.h / 2);
    const p = this.sys.primaryAt(cx, cy, this.hier);
    if (!p) return;
    cam.rebase(p);
    if (p.kind === 'star') return;
    const d = Math.hypot(cam.ox, cam.oy) / p.radius; // 1 = at the surface
    // Full tracking within ~2% of the radius (mountains, low flight), none by 3 radii.
    const s = clamp(1 - Math.log10(Math.max(d / 1.02, 1)) / Math.log10(3 / 1.02), 0, 1);
    if (s <= 0 || !this.lastSimDt) return;
    const ang = this.sys.planarSpin(p) * this.lastSimDt * s;
    const c = Math.cos(ang), sn = Math.sin(ang);
    const ox = cam.ox * c - cam.oy * sn, oy = cam.ox * sn + cam.oy * c;
    cam.ox = ox; cam.oy = oy;
    cam.rot = wrapAngle(cam.rot + ang);
  }

  // ---- simulation -----------------------------------------------------

  frame(dtReal) {
    dtReal = Math.min(dtReal, 0.1);
    this.fps = this.fps * 0.95 + (1 / Math.max(dtReal, 1e-3)) * 0.05;
    const ex = this.explorer;
    // Optional ("Slow time for low flights"): a hop, throw or jetpack flight
    // near the ground lasts seconds, so it can run in real time. Off by
    // default: the speed you chose is kept, and the astronaut's steps shrink
    // on their own near the ground so the physics stays exact at any warp.
    // When on, it stays on for a moment after landing so hops in a row don't
    // flicker between speeds.
    const low = this.slowLow && this.nearGroundFlight() || (ex.grounded && ex.alive && ex.home?.kind !== 'star' &&
      (ex.input.jump || ex.input.thrust));
    this.capGrace = low ? 1.5 : Math.max(0, (this.capGrace || 0) - dtReal);
    this.flightCapped = this.warp > 1 && (low || (this.capGrace > 0 && ex.grounded));
    const warp = this.flightCapped ? 1 : this.warp;
    let want = warp * dtReal;
    // Don't ask for more astronaut steps in one frame than a phone can run.
    if (ex.home && !ex.grounded && ex.alive) want = Math.min(want, ex.maxStep() * 20000);
    const onStep = (h) => {
      if (!ex.home) return;
      ex.updateTides();
      ex.advance(h, warp > 0 ? h / warp : 0);
    };
    let done = 0;
    if (want > 0) done = this.sys.advance(want, MAX_STEPS, onStep);
    else if (ex.home) ex.advance(0, 0);
    this.effectiveWarp = dtReal > 0 ? done / dtReal : 0;
    this.lastSimDt = done;
    // In your hand he turns with the world under him, and so does the view:
    // the ground stays still behind your finger instead of racing past.
    if (ex.held && this.heldCorotate && ex.home && ex.home.kind !== 'star' && done > 0) {
      const ang = this.sys.planarSpin(ex.home) * done;
      const c = Math.cos(ang), sn = Math.sin(ang);
      const px = ex.px * c - ex.py * sn, py = ex.px * sn + ex.py * c;
      ex.px = px; ex.py = py;
      const cam = this.camera;
      if (cam.ref === ex.home) {
        const ox = cam.ox * c - cam.oy * sn, oy = cam.ox * sn + cam.oy * c;
        cam.ox = ox; cam.oy = oy;
        cam.rot = wrapAngle(cam.rot + ang);
      }
      if (this.sling) { // the pulled band turns with him
        const vx = ex.vx * c - ex.vy * sn, vy = ex.vx * sn + ex.vy * c;
        ex.vx = vx; ex.vy = vy;
      } else {
        const v = this.throwVelocity();
        ex.vx = v[0]; ex.vy = v[1];
      }
    }
    this.limited = !this.flightCapped && warp > 0 && done < warp * dtReal * 0.9;

    // Bodies that collided.
    for (const ev of this.sys.events) {
      if (ev.type === 'merge') {
        this.scene.addEffect({ body: ev.into });
        this.emit('toast', { text: `${ev.lost.name} crashed into ${ev.into.name}`, kind: 'warn' });
        if (ex.home === ev.lost) ex.rescue(ev.into);
        if (this.follow?.body === ev.lost) this.followBody(ev.into, false);
        if (this.scene.selected === ev.lost) this.scene.selected = ev.into;
        this.scene.textures.forget(ev.into);
        this.emit('bodies');
      }
    }
    this.sys.events.length = 0;

    this.hier = this.sys.hierarchy();
    if (ex.home) {
      ex.checkHome(this.hier);
      if (!ex.alive) {
        const reason = ex.deathReason;
        ex.respawn();
        this.emit('toast', { text: `${reason}. You are back on your feet.`, kind: 'bad' });
      }
      for (const m of ex.messages) this.emit('toast', m);
      ex.messages.length = 0;
    }
    this.updateCamera(dtReal);
    this.scene.draw(this, dtReal);
  }

  // ---- actions --------------------------------------------------------

  /** Put the astronaut on a world, on its sunlit side. */
  landOn(body) {
    const ex = this.explorer;
    const light = this.scene.lightDir(this.sys, body);
    const toSun = Math.atan2(light[1], light[0]);
    if (hasSolidSurface(body)) {
      let phi = wrapAngle(toSun + 0.35 - this.sys.planarAngle(body));
      // Prefer dry land on ocean worlds.
      const s = surfaceOf(body);
      if (s.sea) {
        for (let i = 0; i < 400 && s.heightAt(phi, 1000) < 5; i++) phi += 0.01;
      }
      ex.land(body, phi);
      this.emit('toast', { text: `Landed on ${body.name}. Gravity here is ${(body.gm / body.radius ** 2).toFixed(2)} m/s².` });
    } else {
      // No ground: start floating at the cloud tops, turning with the planet.
      ex.home = body;
      ex.grounded = false;
      const th = toSun + 0.35;
      const r = body.radius + (body.kind === 'star' ? body.radius : 2000);
      ex.px = r * Math.cos(th); ex.py = r * Math.sin(th);
      const w = this.sys.planarSpin(body);
      ex.vx = -w * ex.py; ex.vy = w * ex.px;
      if (body.kind === 'star') ex.orbit(body, body.radius, th);
      this.emit('toast', { text: body.kind === 'star' ? `In orbit just above ${body.name}'s surface` : `${body.name} has no solid surface. You are falling into the clouds!`, kind: 'warn' });
    }
    ex.alive = true;
    ex.heat = 0;
    ex.updateTides();
    this.hier = this.sys.hierarchy();
    this.followExplorer(true);
    this.emit('explorer');
  }

  /**
   * Put the astronaut wherever the player tapped. On a world: stand on its
   * surface right there. In the air: start there moving with the air (and
   * fall). Above the air: start in a circular orbit through that point.
   */
  placeExplorerAt(sx, sy) {
    const cam = this.camera;
    const ex = this.explorer;
    const [wx, wy] = cam.toWorldRel(sx, sy);
    const rx = cam.ref ? cam.ref.x : 0, ry = cam.ref ? cam.ref.y : 0;
    // Tapped on a world's disk? (Checked on screen so tilted views work.)
    let hit = null, hitD = Infinity;
    const P = [0, 0];
    for (const b of this.sys.bodies) {
      cam.toScreen(b, 0, 0, P);
      const rpx = b.radius * cam.scale;
      const d = Math.hypot(P[0] - sx, P[1] - sy);
      if (d <= Math.max(rpx, 10) && rpx - d < hitD) { hit = b; hitD = rpx - d; }
    }
    if (hit && hit.kind !== 'star') {
      const th = Math.atan2(wy + ry - hit.y, wx + rx - hit.x);
      if (hasSolidSurface(hit)) {
        ex.land(hit, wrapAngle(th - this.sys.planarAngle(hit)));
        this.emit('toast', { text: `Placed on ${hit.name} · gravity ${(hit.gm / hit.radius ** 2).toFixed(2)} m/s²` });
      } else {
        ex.home = hit; ex.grounded = false;
        const r = hit.radius + 2000;
        ex.px = r * Math.cos(th); ex.py = r * Math.sin(th);
        const w = this.sys.planarSpin(hit);
        ex.vx = -w * ex.py; ex.vy = w * ex.px;
        this.emit('toast', { text: `${hit.name} has no solid surface. Falling into the clouds!`, kind: 'warn' });
      }
      ex.alive = true; ex.heat = 0; ex.input.thrust = false;
      ex.updateTides();
      this.hier = this.sys.hierarchy();
      this.followExplorer(true);
      this.emit('explorer');
      return hit;
    }
    // Empty space (or a star's glow): float there.
    const x = wx + rx, y = wy + ry;
    const p = this.sys.primaryAt(x, y, this.hier);
    ex.home = p; ex.grounded = false; ex.alive = true; ex.heat = 0; ex.input.thrust = false;
    ex.px = x - p.x; ex.py = y - p.y;
    const r = Math.hypot(ex.px, ex.py);
    if (p.kind !== 'star' && r - p.radius < atmosphereTop(p)) {
      const w = this.sys.planarSpin(p);
      ex.vx = -w * ex.py; ex.vy = w * ex.px;
      this.emit('toast', { text: `Placed ${(r - p.radius) < 1e4 ? Math.round(r - p.radius) + ' m' : Math.round((r - p.radius) / 1000) + ' km'} above ${p.name}. Here comes the ground!`, kind: 'warn' });
    } else {
      const v = Math.sqrt(p.gm / r);
      ex.vx = -(ex.py / r) * v; ex.vy = (ex.px / r) * v;
      this.emit('toast', { text: `Placed in orbit around ${p.name} at ${(v / 1000).toFixed(2)} km/s` });
    }
    ex.updateTides();
    this.hier = this.sys.hierarchy();
    this.followExplorer(false);
    this.emit('explorer');
    return p;
  }

  orbitAround(body) {
    const ex = this.explorer;
    const alt = Math.max(body.radius * 0.1, atmosphereTop(body) * 1.3, 20e3);
    const light = this.scene.lightDir(this.sys, body);
    ex.orbit(body, alt, Math.atan2(light[1], light[0]) + 1.2);
    ex.alive = true;
    ex.updateTides();
    this.followExplorer(false);
    this.zoomTarget = (Math.min(this.camera.w, this.camera.h) * 0.4) / (body.radius + alt);
    this.emit('toast', { text: `Circular orbit ${Math.round(alt / 1000)} km above ${body.name}` });
    this.emit('explorer');
  }

  /** Add a body built by the creator. spec: makeBody fields; motion: orbit|still|velocity */
  addBody(spec, x, y, vx, vy) {
    const b = makeBody({ ...spec, custom: true });
    b.x = x; b.y = y; b.vx = vx; b.vy = vy;
    this.sys.add(b);
    this.hier = this.sys.hierarchy();
    this.scene.selected = b;
    this.emit('bodies');
    return b;
  }

  removeBody(b) {
    if (this.explorer.home === b) {
      const p = this.hier.get(b)?.parent;
      if (p) {
        const ex = this.explorer;
        ex.px += b.x - p.x; ex.py += b.y - p.y; ex.vx += b.vx - p.vx; ex.vy += b.vy - p.vy;
        ex.home = p;
        ex.grounded = false;
        ex.rescue(null);
      }
    }
    this.sys.remove(b);
    this.scene.textures.forget(b);
    if (this.follow?.body === b) this.follow = null;
    if (this.scene.selected === b) this.scene.selected = null;
    this.hier = this.sys.hierarchy();
    this.emit('bodies');
  }

  /** Body under a screen point, preferring the one drawn biggest. */
  /**
   * Double tap on a world: glide down to the ground at that spot (astronaut
   * or not). Each double tap zooms in further; once there the free camera
   * turns with the ground, so you stay on the surface.
   */
  zoomToSurface(b, sx, sy) {
    const cam = this.camera;
    const rpx = b.radius * cam.scale;
    if (rpx < 40) { this.followBody(b, true); return; } // a dot: fly to the world first
    const [wx, wy] = cam.toWorld(sx, sy);
    const ang = Math.atan2(wy - b.y, wx - b.x);
    const phi = wrapAngle(ang - this.sys.planarAngle(b));
    const h = hasSolidSurface(b) ? Math.max(surfaceOf(b).heightAt(phi, 1), surfaceOf(b).sea ? 0 : -Infinity) : 0;
    // Big steps from far away, ×6 when already close; never past ~60 px/m.
    const near = rpx > Math.min(cam.w, cam.h) * 5;
    const scale = Math.min(60, near ? cam.scale * 6 : Math.max(cam.scale * 6, Math.min(cam.w, cam.h) / 20e3));
    if (this.follow) this.unfollow();
    this.zoomTarget = null;
    this.flyTo = { body: b, phi, h, scale };
    this.emit('follow');
  }
  stepFlyTo(dtReal) {
    const f = this.flyTo, cam = this.camera, b = f.body;
    if (!b.alive) { this.flyTo = null; return; }
    cam.rebase(b);
    // Turn with the world first (the target spot moves at hundreds of m/s,
    // thousands of km/s at high warp), then ease the rest of the way.
    if (this.lastSimDt) {
      const ang = this.sys.planarSpin(b) * this.lastSimDt;
      const c = Math.cos(ang), sn = Math.sin(ang);
      const ox = cam.ox * c - cam.oy * sn, oy = cam.ox * sn + cam.oy * c;
      cam.ox = ox; cam.oy = oy;
      cam.rot = wrapAngle(cam.rot + ang);
    }
    const th = f.phi + this.sys.planarAngle(b);
    const k = 1 - Math.exp(-dtReal * 4);
    const l = Math.log(cam.scale) + (Math.log(f.scale) - Math.log(cam.scale)) * k;
    cam.scale = Math.exp(l);
    // Aim a little above the ground, so the horizon sits just below the middle.
    const r = b.radius + f.h + cam.span * 0.1;
    const tx = r * Math.cos(th), ty = r * Math.sin(th);
    cam.ox += (tx - cam.ox) * k; cam.oy += (ty - cam.oy) * k;
    if (b.radius * cam.scale > cam.h * 0.4) cam.rot = wrapAngle(cam.rot + wrapAngle(th - Math.PI / 2 - cam.rot) * k);
    cam.tilt += (0 - cam.tilt) * k;
    if (Math.abs(Math.log(cam.scale / f.scale)) < 0.01 && Math.hypot(tx - cam.ox, ty - cam.oy) * cam.scale < 1.5) this.flyTo = null;
  }

  /** For a double tap: the world whose surface is under, or within a screen of, the point. */
  pickSurface(sx, sy) {
    const hit = this.pick(sx, sy);
    if (hit) return hit;
    const cam = this.camera;
    let best = null, bestD = Infinity;
    const P = [0, 0];
    for (const b of this.sys.bodies) {
      cam.toScreen(b, 0, 0, P);
      const above = Math.hypot(P[0] - sx, P[1] - sy) - b.radius * cam.scale; // px above its surface
      if (above < Math.max(40, cam.h) && above < bestD) { bestD = above; best = b; }
    }
    return best;
  }
  pick(sx, sy) {
    const cam = this.camera;
    let best = null, bestD = Infinity;
    const P = [0, 0];
    for (const b of this.sys.bodies) {
      cam.toScreen(b, 0, 0, P);
      const rpx = b.radius * cam.scale;
      const d = Math.hypot(P[0] - sx, P[1] - sy);
      const reach = Math.max(22, rpx);
      if (d < reach && d - rpx < bestD) { bestD = d - rpx; best = b; }
    }
    return best;
  }

  // ---- saves ----------------------------------------------------------

  serialize() {
    return {
      format: 'solar-sandbox-space', version: 1,
      system: this.sys.serialize(),
      explorer: this.explorer.serialize(),
      warpIndex: this.warpIndex,
    };
  }

  load(data) {
    if (!data || data.format !== 'solar-sandbox-space') throw new Error('Not a Solar Sandbox: Space save');
    this.sys = SolarSystem.deserialize(data.system);
    if (!this.sys.bodies.length) throw new Error('The save has no bodies');
    const e = data.explorer || {};
    this.explorer = new Explorer(this.sys);
    const home = this.sys.bodies.find((b) => b.id === e.homeId) || this.sys.bodies[0];
    this.explorer.home = home;
    this.explorer.engine = e.engine === 'rocket' ? 'rocket' : 'jetpack';
    this.explorer.suit = e.suit === 'real' ? 'real' : 'tough';
    if (e.grounded && hasSolidSurface(home)) this.explorer.land(home, +e.phiB || 0);
    else {
      this.explorer.px = +e.px || home.radius * 2; this.explorer.py = +e.py || 0;
      this.explorer.vx = +e.vx || 0; this.explorer.vy = +e.vy || 0;
    }
    this.explorer.updateTides();
    this.hier = this.sys.hierarchy();
    this.warpIndex = clamp(+data.warpIndex || 0, 0, WARPS.length - 1);
    this.scene.textures = new (this.scene.textures.constructor)();
    this.scene.selected = null;
    this.followBody(home, true);
    this.emit('reset');
  }

  // ---- input ----------------------------------------------------------

  bindInput() {
    const el = this.canvas;
    const pts = new Map();
    let gesture = null;
    let lastTap = 0;
    const pos = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    el.addEventListener('pointerdown', (e) => {
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or already gone */ }
      pts.set(e.pointerId, pos(e));
      if (pts.size === 1) {
        const p = pos(e);
        gesture = { type: 'tap', start: p, last: p, t: performance.now() };
        // A placing tool can claim the press (to drag a planet, say);
        // otherwise a drag still pans the view.
        if (this.placing) gesture.claim = this.placing.down?.(p) === true;
        else if (this.throwMode !== 'look' && this.canGrab(p[0], p[1])) {
          // On the ground you pick him up at once. In flight (an orbit, say)
          // nothing happens until you actually drag: a tap must not touch
          // his orbit.
          const now = this.groundedOrLow();
          const type = this.throwMode === 'sling' ? 'sling' : 'grab';
          gesture = { type, start: p, moved: false, pending: !now };
          if (now) { if (type === 'sling') this.slingStart(p); else this.grab(p); }
        }
      } else if (pts.size === 2) {
        if (gesture?.type === 'grab' && !gesture.pending) this.release(false);
        if (gesture?.type === 'sling' && !gesture.pending) this.slingEnd(true);
        const [a, b] = [...pts.values()];
        gesture = { type: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pos(e);
      pts.set(e.pointerId, p);
      if (!gesture) return;
      if (gesture.type === 'sling' || gesture.type === 'grab') {
        if (Math.hypot(p[0] - gesture.start[0], p[1] - gesture.start[1]) > 6) gesture.moved = true;
        if (gesture.pending) {
          if (!gesture.moved) return;
          gesture.pending = false;
          if (gesture.type === 'sling') this.slingStart(gesture.start); else this.grab(gesture.start);
        }
        if (gesture.type === 'sling') this.slingMove(p); else this.moveHeld(p);
        return;
      }
      if (gesture.type === 'settle') return; // a finger left over from a pinch
      if (gesture.type === 'pinch' && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (gesture.d > 0) this.zoomAt(d / gesture.d, mid[0], mid[1]);
        if (!this.follow) this.camera.pan(mid[0] - gesture.mid[0], mid[1] - gesture.mid[1]);
        gesture.d = d; gesture.mid = mid;
        return;
      }
      if (this.placing?.drag && gesture.claim && gesture.type !== 'pan') {
        if (gesture.type === 'tap' && Math.hypot(p[0] - gesture.start[0], p[1] - gesture.start[1]) < 4) return;
        this.placing.drag(p, gesture.start);
        gesture.type = 'place';
        return;
      }
      if (gesture.type === 'tap' && Math.hypot(p[0] - gesture.start[0], p[1] - gesture.start[1]) > 8) {
        gesture.type = 'pan';
        this.flyTo = null;
        this.unfollow();
      }
      if (gesture.type === 'pan') {
        this.camera.pan(p[0] - gesture.last[0], p[1] - gesture.last[1]);
      }
      gesture.last = p;
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pos(e);
      pts.delete(e.pointerId);
      if ((gesture?.type === 'grab' || gesture?.type === 'sling') && gesture.pending) {
        // Just a tap on him: watch him, leave his flight alone.
        gesture = null;
        if (this.follow?.type !== 'explorer') this.followExplorer(false);
        return;
      }
      if (gesture?.type === 'grab') {
        this.release(gesture.moved);
        gesture = null;
        return;
      }
      if (gesture?.type === 'sling') {
        this.slingEnd(false);
        gesture = null;
        return;
      }
      if (gesture?.type === 'tap' && pts.size === 0) {
        const now = performance.now();
        const dbl = now - lastTap < 320 && this.lastTapAt && Math.hypot(p[0] - this.lastTapAt[0], p[1] - this.lastTapAt[1]) < 50;
        const b = this.placing ? null : dbl ? this.pickSurface(p[0], p[1]) : this.pick(p[0], p[1]);
        if (this.placing) this.placing.tap(p);
        else if (this.astroFocus && this.explorer.home && this.canGrab(p[0], p[1])) {
          // Tapping him brings the camera back to him.
          this.followExplorer(false);
        } else if (dbl && b) {
          // Double tap: zoom down to the surface right there.
          this.zoomToSurface(b, p[0], p[1]);
        } else if (dbl) {
          this.zoomAt(2.5, p[0], p[1]);
        } else if (!(this.astroFocus && this.explorer.home)) {
          // (Playing as the astronaut, a stray single tap never takes his buttons away.)
          this.select(b);
        }
        this.lastTapAt = p;
        lastTap = now;
      } else if (gesture?.type === 'place' && this.placing?.up) {
        this.placing.up(p);
      }
      if (pts.size === 0) gesture = null;
      else if (pts.size === 1 && gesture?.type === 'pinch') {
        // Lifting one finger after a pinch must not turn into a drag that
        // throws the camera off the thing it follows.
        gesture = { type: 'settle' };
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = pos(e);
      this.zoomAt(Math.exp(-e.deltaY * 0.0015), x, y);
    }, { passive: false });
  }

  // ---- grabbing and throwing the astronaut ---------------------------

  /** Is the screen point on (or very near) the astronaut? */
  canGrab(sx, sy) {
    const ex = this.explorer;
    if (!ex.home || !ex.alive) return false;
    const cam = this.camera;
    const [fx, fy] = cam.toScreen(ex.home, ex.px, ex.py);
    const [ux, uy] = ex.up();
    const [cx, cy] = cam.toScreen(ex.home, ex.px + ux * 0.9, ex.py + uy * 0.9);
    const reach = Math.max(34, cam.scale * 1.1);
    return Math.hypot(fx - sx, fy - sy) < reach || Math.hypot(cx - sx, cy - sy) < reach;
  }

  /** Screen point → position relative to the astronaut's home world. */
  homeRel(sx, sy) {
    const cam = this.camera;
    const home = this.explorer.home;
    const [wx, wy] = cam.toWorldRel(sx, sy);
    const rx = cam.ref ? cam.ref.x : 0, ry = cam.ref ? cam.ref.y : 0;
    return [wx + rx - home.x, wy + ry - home.y];
  }

  /**
   * Keep tracking him from this exact spot: without it the camera would
   * miss one frame of his motion (the ground moves ~7 m per frame on Earth)
   * and he'd jump off screen as you let go.
   */
  keepCamTarget() {
    const ex = this.explorer;
    if (!ex.home) { this.camTarget = null; return; }
    const [ux, uy] = ex.up();
    this.camTarget = { home: ex.home, x: ex.px + ux * 0.9, y: ex.py + uy * 0.9 };
  }

  /** Standing, or flying within 10 km of a world's surface? */
  groundedOrLow() {
    const ex = this.explorer;
    if (!ex.home) return false;
    if (ex.grounded) return true;
    return ex.home.kind !== 'star' && Math.abs(ex.r - ex.home.radius) < 10e3;
  }
  /** Remember how he was moving when you took him (see throwVelocity). */
  holdStart() {
    const ex = this.explorer;
    // Taken from the ground (or low air) he turns with the world in your hand;
    // taken from an orbit he keeps his own velocity to add your flick to.
    this.heldCorotate = this.groundedOrLow();
    this.heldV0 = [ex.vx, ex.vy];
  }
  grab(p) {
    const ex = this.explorer;
    this.holdStart();
    ex.held = true;
    ex.grounded = false;
    ex.input.thrust = false;
    this.holding = true;
    this.camera.rebase(ex.home);
    const [x, y] = this.homeRel(p[0], p[1]);
    // Keep the grip point: you hold him where your finger touched him.
    this.grip = [ex.px - x, ex.py - y];
    this.heldSamples = [this.heldSample(ex.px, ex.py)];
    this.emit('grab');
  }

  moveHeld(p) {
    const ex = this.explorer;
    if (!ex.held) return;
    let [x, y] = this.homeRel(p[0], p[1]);
    x += this.grip[0]; y += this.grip[1];
    // Not through the ground.
    const b = ex.home;
    const r = Math.hypot(x, y) || 1;
    const gh = ex.groundAt(Math.atan2(y, x) - this.sys.planarAngle(b));
    if (Number.isFinite(gh) && r < b.radius + gh) {
      const k = (b.radius + gh) / r;
      x *= k; y *= k;
    }
    ex.px = x; ex.py = y;
    const now = performance.now();
    this.heldSamples.push(this.heldSample(x, y));
    while (this.heldSamples.length > 2 && now - this.heldSamples[0].t > 90) this.heldSamples.shift();
    const v = this.throwVelocity();
    ex.vx = v[0]; ex.vy = v[1];
  }

  /**
   * Speed of the finger in the simulation's own time: what you see on screen
   * keeps moving the same way after you let go, at any time warp.
   */
  /** A finger sample in the world's turning frame (so holding still is 0). */
  heldSample(x, y) {
    const a = this.heldCorotate ? -this.sys.planarAngle(this.explorer.home) : 0;
    const c = Math.cos(a), sn = Math.sin(a);
    return { x: x * c - y * sn, y: x * sn + y * c, t: performance.now() };
  }
  throwVelocity() {
    const s = this.heldSamples;
    const ex = this.explorer;
    const w = this.sys.planarSpin(ex.home);
    // At rest you move with the ground (or the air) under you; out in space
    // he keeps the velocity he had when you took him.
    const base = this.heldCorotate || !this.heldV0 ? [-w * ex.py, w * ex.px] : [...this.heldV0];
    if (!s || s.length < 2) return base;
    const a = s[0], b = s[s.length - 1];
    const dt = (b.t - a.t) / 1000;
    if (dt <= 0 || performance.now() - b.t > 120) return base;
    // After release he flies near the ground in real time (see frame()).
    let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
    if (this.heldCorotate) { // back from the turning frame
      const an = this.sys.planarAngle(ex.home), c = Math.cos(an), sn = Math.sin(an);
      [vx, vy] = [vx * c - vy * sn, vx * sn + vy * c];
    }
    let v = Math.hypot(vx, vy);
    if (v > 0) {
      // Your finger crosses the whole view in a split second, so its raw
      // speed is absurd (hundreds of km/s zoomed out). Instead the throw
      // follows how fast you flick, on the same scale as the slingshot:
      // faster flick, faster throw. A brisk flick (1000 px/s) gives
      // √(g·view width): a toss when you're close, about orbital speed when
      // the view shows the orbit, an escape with a hard flick.
      const fpx = v * this.camera.scale;
      const out = this.throwScale() * (fpx / 1000) ** 1.5;
      vx *= out / v; vy *= out / v; v = out;
    }
    const MAX = 3e5; // 300 km/s: enough to leave the Solar System
    if (v > MAX) { vx *= MAX / v; vy *= MAX / v; }
    return [base[0] + vx, base[1] + vy];
  }

  release(thrown) {
    const ex = this.explorer;
    if (!ex.held) return;
    const v = this.throwVelocity();
    ex.vx = v[0]; ex.vy = v[1];
    ex.held = false;
    ex.heat = 0;
    this.holding = false;
    this.heldSamples = null;
    ex.updateTides();
    const w = this.sys.planarSpin(ex.home);
    const rel = Math.hypot(ex.vx + w * ex.py, ex.vy - w * ex.px);
    if (thrown && rel > 0.5) {
      const o = ex.orbitInfo();
      const esc = Math.sqrt((2 * ex.home.gm) / ex.r);
      let note = '';
      if (o.speed > esc) note = ` · faster than ${ex.home.name}'s escape speed!`;
      else if (o.bound && o.periapsis > 0 && ex.altitude() > 1000) note = ' · into orbit';
      this.emit('toast', { text: `Thrown at ${rel < 1000 ? rel.toFixed(1) + ' m/s' : (rel / 1000).toFixed(2) + ' km/s'}${note}` });
    }
    if (this.follow?.type !== 'explorer') this.followExplorer(false);
    this.keepCamTarget();
    this.emit('explorer');
  }

  /** Throw speed of a brisk flick near a surface, for the current zoom. */
  throwScale() {
    const ex = this.explorer;
    const g = ex.home.gm / (ex.r * ex.r);
    return Math.sqrt(g * this.camera.span);
  }

  /** Is the astronaut in the air (or in your hand) close to a world's surface? */
  nearGroundFlight() {
    const ex = this.explorer;
    if (!ex.home || !ex.alive || (ex.grounded && !ex.held)) return false;
    if (ex.home.kind === 'star') return false;
    const alt = ex.r - ex.home.radius;
    // Deep inside a giant there's no ground to hit: the chosen speed applies.
    if (alt < -10e3 && !hasSolidSurface(ex.home)) return false;
    return alt < 10e3;
  }

  setSlowLow(on) {
    this.slowLow = !!on;
    try { localStorage.setItem('solarspace.slowLow', on ? '1' : '0'); } catch { /* private mode */ }
  }

  setThrowMode(m) {
    this.throwMode = m === 'sling' || m === 'look' ? m : 'throw';
    try { localStorage.setItem('solarspace.throwMode', this.throwMode); } catch { /* private mode */ }
    this.emit('throwMode');
  }

  // ---- slingshot: pull back, let go ----------------------------------

  slingStart(p) {
    const ex = this.explorer;
    this.holdStart();
    this.sling = { wasGrounded: ex.grounded, phi: ex.phiB, finger: p, speed: 0, vx: ex.vx, vy: ex.vy };
    ex.held = true;
    ex.input.thrust = false;
    this.holding = true;
    this.camera.rebase(ex.home);
    this.slingMove(p);
  }

  /** Where the band is anchored on screen: the astronaut's chest. */
  slingAnchor() {
    const ex = this.explorer;
    const [ux, uy] = ex.up();
    const lift = this.camera.scale * 1.8 >= 10 ? 0.9 : 0;
    return this.camera.toScreen(ex.home, ex.px + ux * lift, ex.py + uy * lift);
  }

  /**
   * Launch speed for a pull of `px` pixels. A full pull (about 40% of the
   * screen) throws about as high as the screen is tall under local gravity,
   * whatever the zoom: a few m/s on the ground, km/s from orbit.
   */
  slingSpeed(px) {
    const ex = this.explorer;
    const cam = this.camera;
    const full = Math.min(cam.w, cam.h) * 0.4;
    const g = ex.home.gm / (ex.r * ex.r);
    const vScale = Math.sqrt(g * cam.span);
    return vScale * Math.pow(Math.min(px, full * 3) / full, 1.5);
  }

  slingMove(p) {
    const sl = this.sling;
    if (!sl) return;
    const ex = this.explorer;
    const cam = this.camera;
    sl.finger = p;
    const a = this.slingAnchor();
    const dx = a[0] - p[0], dy = a[1] - p[1]; // launch goes away from the finger
    const px = Math.hypot(dx, dy);
    sl.px = px;
    sl.speed = px < 12 ? 0 : this.slingSpeed(px);
    // Screen direction → world direction.
    const w0 = cam.toWorldRel(a[0], a[1]);
    const w1 = cam.toWorldRel(a[0] + dx, a[1] + dy);
    const wl = Math.hypot(w1[0] - w0[0], w1[1] - w0[1]) || 1;
    const w = this.sys.planarSpin(ex.home);
    const bx = sl.wasGrounded ? -w * ex.py : sl.vx, by = sl.wasGrounded ? w * ex.px : sl.vy;
    ex.vx = bx + ((w1[0] - w0[0]) / wl) * sl.speed;
    ex.vy = by + ((w1[1] - w0[1]) / wl) * sl.speed;
    ex.grounded = false; // so the predicted path is drawn
  }

  slingEnd(cancel) {
    const sl = this.sling;
    const ex = this.explorer;
    if (!sl) return;
    this.sling = null;
    this.holding = false;
    ex.held = false;
    if (cancel || sl.speed <= 0) {
      if (sl.wasGrounded) ex.land(ex.home, sl.phi);
      else { ex.vx = sl.vx; ex.vy = sl.vy; }
      return;
    }
    if (sl.wasGrounded) ex.lift();
    ex.heat = 0;
    ex.updateTides();
    const v = sl.speed;
    const o = ex.orbitInfo();
    const esc = Math.sqrt((2 * ex.home.gm) / ex.r);
    this.emit('toast', { text: `Slingshot! ${v < 1000 ? v.toFixed(1) + ' m/s' : (v / 1000).toFixed(2) + ' km/s'}${o.speed > esc ? ` · escaping ${ex.home.name}` : ''}` });
    if (this.follow?.type !== 'explorer') this.followExplorer(false);
    this.keepCamTarget();
    this.emit('explorer');
  }

  zoomAt(k, sx, sy) {
    this.zoomTarget = null;
    this.flyTo = null;
    if (this.follow) {
      // Zoom about the followed thing so it stays centred.
      this.camera.zoomAt(k, this.camera.w / 2, this.camera.h / 2);
    } else {
      this.camera.zoomAt(k, sx, sy);
    }
    this.emit('zoom');
  }

  unfollow() {
    if (!this.follow) return;
    this.follow = null;
    this.zoomTarget = null;
    this.emit('follow');
  }

  select(b) {
    if (b && this.astroFocus) { this.astroFocus = false; this.emit('follow'); }
    this.scene.selected = b;
    this.emit('select', b);
  }
}
