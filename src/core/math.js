// Solar Sandbox 2D — core math and geometry helpers.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// World units are meters, +y is up, angles are radians (counter-clockwise).

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function snap(v, step) {
  if (!step) return v;
  return Math.round(v / step) * step;
}

/** Round to a fixed number of decimals (keeps saved files tidy). */
export function round(v, decimals = 4) {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

/** Normalize an angle to (-PI, PI]. */
export function normAngle(a) {
  a = a % TAU;
  if (a <= -Math.PI) a += TAU;
  else if (a > Math.PI) a -= TAU;
  return a;
}

export function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

export function rotate(x, y, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

/** Transform a point from a frame (x, y, angle) local space to world space. */
export function toWorld(frame, lx, ly) {
  const c = Math.cos(frame.angle), s = Math.sin(frame.angle);
  return { x: frame.x + lx * c - ly * s, y: frame.y + lx * s + ly * c };
}

/** Transform a world point into a frame's local space. */
export function toLocal(frame, wx, wy) {
  const dx = wx - frame.x, dy = wy - frame.y;
  const c = Math.cos(frame.angle), s = Math.sin(frame.angle);
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

/** Ray-casting point-in-polygon test. pts: [{x,y}] */
export function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Distance from point to segment. */
export function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Signed area of a polygon (positive when counter-clockwise). */
export function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j].x * pts[i].y) - (pts[i].x * pts[j].y);
  }
  return a / 2;
}

export function polygonCentroid(pts) {
  let cx = 0, cy = 0, a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const cross = pts[j].x * pts[i].y - pts[i].x * pts[j].y;
    a += cross;
    cx += (pts[j].x + pts[i].x) * cross;
    cy += (pts[j].y + pts[i].y) * cross;
  }
  a /= 2;
  if (Math.abs(a) < 1e-12) return { x: pts[0].x, y: pts[0].y };
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Small deterministic PRNG (mulberry32) for decorations and particles. */
export function rng(seed = 1) {
  let t = seed >>> 0;
  return function next() {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
