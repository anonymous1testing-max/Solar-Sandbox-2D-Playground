// Solar Sandbox 2D — 2D camera (world meters <-> screen CSS pixels).
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { clamp } from '../core/math.js';

export class Camera {
  constructor() {
    this.x = 0;
    this.y = 2;
    this.zoom = 40; // CSS pixels per meter
    this.minZoom = 4;
    this.maxZoom = 220;
    this.width = 1;
    this.height = 1;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
  }

  worldToScreen(x, y) {
    return { x: (x - this.x) * this.zoom + this.width / 2, y: this.height / 2 - (y - this.y) * this.zoom };
  }

  screenToWorld(sx, sy) {
    return { x: (sx - this.width / 2) / this.zoom + this.x, y: (this.height / 2 - sy) / this.zoom + this.y };
  }

  /** Meters covered by `px` screen pixels. */
  px(px = 1) {
    return px / this.zoom;
  }

  pan(dxPx, dyPx) {
    this.x -= dxPx / this.zoom;
    this.y += dyPx / this.zoom;
  }

  /** Zoom by `factor`, keeping the world point under (sx, sy) fixed. */
  zoomAt(sx, sy, factor) {
    const before = this.screenToWorld(sx, sy);
    this.zoom = clamp(this.zoom * factor, this.minZoom, this.maxZoom);
    const after = this.screenToWorld(sx, sy);
    this.x += before.x - after.x;
    this.y += before.y - after.y;
  }

  /** Fit a world rectangle into the view, leaving `marginPx` around it. */
  fit(b, marginPx = 60, insets = { top: 0, bottom: 0 }) {
    const w = Math.max(1, b.x1 - b.x0), h = Math.max(1, b.y1 - b.y0);
    const availW = Math.max(50, this.width - marginPx * 2);
    const availH = Math.max(50, this.height - marginPx * 2 - insets.top - insets.bottom);
    this.zoom = clamp(Math.min(availW / w, availH / h), this.minZoom, 90);
    this.x = (b.x0 + b.x1) / 2;
    // shift so the rect is centered in the area between the insets
    this.y = (b.y0 + b.y1) / 2 + (insets.bottom - insets.top) / 2 / this.zoom;
  }

  /** Smoothly follow a target point. */
  follow(target, dt, strength = 4) {
    const k = 1 - Math.exp(-strength * dt);
    this.x += (target.x - this.x) * k;
    this.y += (target.y - this.y) * k;
  }

  /** Apply the world transform (y up) to a 2D context. */
  applyTo(ctx, dpr) {
    const z = this.zoom * dpr;
    ctx.setTransform(z, 0, 0, -z, dpr * (this.width / 2 - this.x * this.zoom), dpr * (this.height / 2 + this.y * this.zoom));
  }

  /** Visible world rectangle. */
  viewRect() {
    const a = this.screenToWorld(0, this.height), b = this.screenToWorld(this.width, 0);
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
  }

  toJSON() {
    return { x: this.x, y: this.y, zoom: this.zoom };
  }
}
