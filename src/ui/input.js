// Solar Sandbox 2D — pointer input: routes touches/mouse to the active mode,
// and handles two-finger pinch-zoom + pan and mouse-wheel zoom itself.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

export class InputController {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} app  must provide: camera, invalidate(), handler() -> {down, move, up, cancel, hover}
   */
  constructor(canvas, app) {
    this.canvas = canvas;
    this.app = app;
    this.pointers = new Map();
    this.pinch = null;
    this.blocked = new Set(); // pointers that must not start a gesture (left over from a pinch)
    this.active = null; // pointer id driving a single-finger gesture

    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('pointercancel', (e) => this.onUp(e, true));
    canvas.addEventListener('lostpointercapture', (e) => { if (this.pointers.has(e.pointerId)) this.onUp(e, true); });
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Cancel the touch defaults: otherwise the browser fires a synthetic "click"
    // after touchend, which can land on UI that just opened under the finger
    // (e.g. the property sheet appearing after placing a part).
    const block = (e) => { if (e.cancelable) e.preventDefault(); };
    canvas.addEventListener('touchstart', block, { passive: false });
    canvas.addEventListener('touchend', block, { passive: false });
    canvas.addEventListener('touchmove', block, { passive: false });
  }

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  onDown(e) {
    e.preventDefault();
    this.app.unlockAudio?.();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = this.pos(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      // second finger: abandon the single-finger gesture and start pinching
      if (this.active !== null) this.app.handler().cancel();
      this.active = null;
      const [a, b] = [...this.pointers.values()];
      this.pinch = { dist: Math.hypot(b.x - a.x, b.y - a.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      return;
    }
    if (this.pointers.size > 2 || this.pinch) return;
    if (e.pointerType === 'mouse' && e.button !== 0) {
      // right / middle mouse button pans
      this.active = e.pointerId;
      this.mousePan = p;
      return;
    }
    this.active = e.pointerId;
    this.mousePan = null;
    this.app.handler().down(p.x, p.y, e);
  }

  onMove(e) {
    const p = this.pos(e);
    if (!this.pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') this.app.handler().hover?.(p.x, p.y);
      return;
    }
    this.pointers.set(e.pointerId, p);
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const cam = this.app.camera;
      cam.pan(mid.x - this.pinch.mid.x, mid.y - this.pinch.mid.y);
      if (this.pinch.dist > 10) cam.zoomAt(mid.x, mid.y, d / this.pinch.dist);
      this.pinch = { dist: d, mid };
      this.app.onCameraMoved?.();
      this.app.invalidate();
      return;
    }
    if (e.pointerId !== this.active) return;
    if (this.mousePan) {
      this.app.camera.pan(p.x - this.mousePan.x, p.y - this.mousePan.y);
      this.mousePan = p;
      this.app.onCameraMoved?.();
      this.app.invalidate();
      return;
    }
    this.app.handler().move(p.x, p.y, e);
  }

  onUp(e, cancelled = false) {
    const p = this.pos(e);
    this.pointers.delete(e.pointerId);
    if (this.pinch) {
      if (this.pointers.size < 2) {
        this.pinch = null;
        for (const id of this.pointers.keys()) this.blocked.add(id);
      }
      return;
    }
    if (this.blocked.has(e.pointerId)) {
      this.blocked.delete(e.pointerId);
      return;
    }
    if (e.pointerId !== this.active) return;
    this.active = null;
    if (this.mousePan) {
      this.mousePan = null;
      return;
    }
    if (cancelled) this.app.handler().cancel();
    else this.app.handler().up(p.x, p.y, e);
  }

  onWheel(e) {
    e.preventDefault();
    const p = this.pos(e);
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    this.app.camera.zoomAt(p.x, p.y, factor);
    this.app.onCameraMoved?.();
    this.app.invalidate();
  }
}

/** Test-mode pointer handler: drag dynamic parts with a finger, otherwise pan. */
export class TestHandler {
  constructor(app) {
    this.app = app;
    this.mode = null;
  }

  down(sx, sy) {
    const w = this.app.camera.screenToWorld(sx, sy);
    if (this.app.sim?.grab(w.x, w.y)) {
      this.mode = 'grab';
      this.app.sfx?.play('click');
    } else {
      this.mode = 'pan';
      this.last = { x: sx, y: sy };
    }
  }

  move(sx, sy) {
    if (this.mode === 'grab') {
      const w = this.app.camera.screenToWorld(sx, sy);
      this.app.sim?.drag(w.x, w.y);
    } else if (this.mode === 'pan') {
      this.app.camera.pan(sx - this.last.x, sy - this.last.y);
      this.last = { x: sx, y: sy };
      this.app.setFollow?.(false);
    }
  }

  up() {
    if (this.mode === 'grab') this.app.sim?.release();
    this.mode = null;
  }

  cancel() {
    this.up();
  }

  hover() {}
}
