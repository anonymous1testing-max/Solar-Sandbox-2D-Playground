// Solar Sandbox: Space — camera.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// An orthographic camera over the orbital plane. Zoom is a single number,
// pixels per metre, that spans about 25 orders of magnitude: from a few
// centimetres across the screen to the whole Solar System. The camera's
// centre is stored relative to a reference body so that, even 30 AU from the
// Sun, positions near you keep sub-millimetre precision.
//
// rot turns the view so that "up" on screen can follow the astronaut's local
// up; tilt leans the view to see the system at an angle (3D look).

import { clamp } from '../core/units.js';

export const MIN_SCALE = 1e-13; // px/m: ~0.6 light-years across a phone
export const MAX_SCALE = 400; // px/m: 1 m is 400 px

export class Camera {
  constructor() {
    this.ref = null; // body the centre is measured from
    this.ox = 0; this.oy = 0; // centre relative to ref, m
    this.scale = 1e-9;
    this.rot = 0;
    this.tilt = 0;
    this.w = 1; this.h = 1; this.dpr = 1;
  }

  resize(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = dpr;
  }

  /** Absolute centre in world metres (loses precision far out; display only). */
  get cx() { return (this.ref ? this.ref.x : 0) + this.ox; }
  get cy() { return (this.ref ? this.ref.y : 0) + this.oy; }

  setCentre(ref, ox = 0, oy = 0) {
    this.ref = ref; this.ox = ox; this.oy = oy;
  }

  /** Re-express the centre relative to another body without moving it. */
  rebase(ref) {
    if (ref === this.ref) return;
    const ax = this.ref ? this.ref.x : 0, ay = this.ref ? this.ref.y : 0;
    const bx = ref ? ref.x : 0, by = ref ? ref.y : 0;
    this.ox += ax - bx; this.oy += ay - by;
    this.ref = ref;
  }

  /**
   * Screen position (CSS px) of a point given relative to a body:
   * world = body + (dx, dy). Pass body = null for absolute coordinates.
   */
  toScreen(body, dx, dy, out = [0, 0]) {
    let x, y;
    if (body === this.ref) { x = dx - this.ox; y = dy - this.oy; }
    else {
      const bx = body ? body.x : 0, by = body ? body.y : 0;
      const rx = this.ref ? this.ref.x : 0, ry = this.ref ? this.ref.y : 0;
      x = (bx - rx) + dx - this.ox; y = (by - ry) + dy - this.oy;
    }
    const c = Math.cos(-this.rot), s = Math.sin(-this.rot);
    const vx = x * c - y * s;
    const vy = (x * s + y * c) * Math.cos(this.tilt);
    out[0] = this.w / 2 + vx * this.scale;
    out[1] = this.h / 2 - vy * this.scale;
    return out;
  }

  /** Screen point → offset from ref (m), on the orbital plane. */
  toWorldRel(sx, sy) {
    const vx = (sx - this.w / 2) / this.scale;
    const vy = -(sy - this.h / 2) / this.scale / Math.max(0.05, Math.cos(this.tilt));
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return [vx * c - vy * s + this.ox, vx * s + vy * c + this.oy];
  }

  /** Screen point → absolute world position (display precision). */
  toWorld(sx, sy) {
    const [x, y] = this.toWorldRel(sx, sy);
    return [x + (this.ref ? this.ref.x : 0), y + (this.ref ? this.ref.y : 0)];
  }

  /** Zoom by factor k keeping the screen point (sx, sy) fixed. */
  zoomAt(k, sx, sy) {
    const before = this.toWorldRel(sx, sy);
    this.scale = clamp(this.scale * k, MIN_SCALE, MAX_SCALE);
    const after = this.toWorldRel(sx, sy);
    this.ox += before[0] - after[0];
    this.oy += before[1] - after[1];
  }

  /** Pan by a screen-space drag. */
  pan(dxPx, dyPx) {
    const vx = -dxPx / this.scale;
    const vy = dyPx / this.scale / Math.max(0.05, Math.cos(this.tilt));
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    this.ox += vx * c - vy * s;
    this.oy += vx * s + vy * c;
  }

  /** Metres per screen width. */
  get span() { return this.w / this.scale; }
}
