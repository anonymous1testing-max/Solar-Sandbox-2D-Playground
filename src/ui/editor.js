// Solar Sandbox 2D — build-mode editor (tools, selection, gestures).
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// DOM-free: receives screen-space pointer events from the input controller and
// edits the app's Contraption. Every finished edit is committed to history.

import { CONNECTOR_TYPES, PART_TYPES, partShape, partRadius } from '../data/partTypes.js';
import { insideTerrain } from '../data/challenges.js';
import { snap, toLocal, toWorld, dist, DEG, normAngle, clamp } from '../core/math.js';

const SLOP = 9; // px before a press becomes a drag
const LONG_PRESS_MS = 480;
const HANDLE_RADIUS = 26; // px touch radius
const ROTATE_SNAP = 15 * DEG;

export class Editor {
  constructor(app) {
    this.app = app;
    this.tool = { kind: 'select' };
    this.selection = { parts: new Set(), joint: null };
    this.pending = null; // first end of a two-point connector
    this.gesture = null;
    this.cursor = null;
    this.live = null; // before-state of an in-progress slider edit
  }

  get c() {
    return this.app.contraption;
  }

  get cam() {
    return this.app.camera;
  }

  // ---------------------------------------------------------------- tools & selection
  setTool(tool) {
    this.tool = tool || { kind: 'select' };
    this.pending = null;
    this.app.onToolChanged?.();
    this.app.invalidate();
  }

  select(partIds = [], jointId = null) {
    this.selection = { parts: new Set(partIds), joint: jointId };
    this.app.onSelectionChanged?.();
    this.app.invalidate();
  }

  clearSelection() {
    this.select([], null);
  }

  selectedParts() {
    return [...this.selection.parts].map((id) => this.c.getPart(id)).filter(Boolean);
  }

  /** Drop selection entries that no longer exist (after undo, delete...). */
  pruneSelection() {
    const parts = [...this.selection.parts].filter((id) => this.c.getPart(id));
    const joint = this.selection.joint && this.c.getJoint(this.selection.joint) ? this.selection.joint : null;
    if (parts.length !== this.selection.parts.size || joint !== this.selection.joint) this.select(parts, joint);
  }

  // ---------------------------------------------------------------- helpers
  world(sx, sy) {
    return this.cam.screenToWorld(sx, sy);
  }

  snapOn() {
    return this.app.settings.snap;
  }

  pinsAllowed(pt) {
    const rules = this.app.challenge?.rules;
    if (!rules || !rules.pins || rules.pins === 'anywhere') return true;
    if (rules.pins === 'none') return false;
    return insideTerrain(pt.x, pt.y, this.app.terrain);
  }

  pinRefusal() {
    const rules = this.app.challenge?.rules;
    return rules?.pins === 'none'
      ? 'Background pins are not allowed in this challenge.'
      : 'Pins must go on solid ground in this challenge.';
  }

  /** Screen-space handles for the current selection. */
  handles() {
    if (this.tool.kind !== 'select' || this.app.mode !== 'build') return [];
    const parts = this.selectedParts();
    if (!parts.length) return [];
    if (this.gesture && !['rotate', 'resize', 'press'].includes(this.gesture.type)) return [];
    const out = [];
    const center = parts.length === 1 ? { x: parts[0].x, y: parts[0].y } : this.c.centerOf(parts.map((p) => p.id));
    const cs = this.cam.worldToScreen(center.x, center.y);
    const radiusPx = parts.length === 1 ? partRadius(parts[0]) * this.cam.zoom : (() => {
      const b = this.c.bounds(parts.map((p) => p.id));
      return Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 * this.cam.zoom;
    })();
    const rd = Math.max(radiusPx + 34, 52);
    out.push({ kind: 'rotate', x: cs.x, y: cs.y - rd, line: cs });
    if (parts.length === 1) {
      const p = parts[0];
      if (partShape(p) === 'circle') {
        const w = this.cam.worldToScreen(p.x + p.r, p.y);
        out.push({ kind: 'resize', axis: 'r', x: w.x + 4, y: w.y });
      } else {
        const ew = toWorld(p, p.w / 2, 0);
        const sw = this.cam.worldToScreen(ew.x, ew.y);
        const dir = { x: Math.cos(p.angle), y: -Math.sin(p.angle) };
        out.push({ kind: 'resize', axis: 'w', x: sw.x + dir.x * 16, y: sw.y + dir.y * 16 });
        if (p.type !== 'beam' || p.h * this.cam.zoom > 18) {
          const eh = toWorld(p, 0, p.h / 2);
          const sh = this.cam.worldToScreen(eh.x, eh.y);
          const up = { x: -Math.sin(p.angle), y: -Math.cos(p.angle) };
          out.push({ kind: 'resize', axis: 'h', x: sh.x + up.x * 16, y: sh.y + up.y * 16 });
        }
      }
    }
    return out;
  }

  handleAt(sx, sy) {
    for (const h of this.handles()) if (dist(h.x, h.y, sx, sy) <= HANDLE_RADIUS) return h;
    return null;
  }

  partAt(w, list = null) {
    const pad = this.cam.px(6);
    return (list || this.c.partsAt(w.x, w.y, pad))[0] || null;
  }

  // ---------------------------------------------------------------- pointer API
  down(sx, sy) {
    const w = this.world(sx, sy);
    const hits = this.c.partsAt(w.x, w.y, this.cam.px(6));
    const g = {
      type: 'press',
      sx, sy, last: { sx, sy },
      w,
      hits,
      handle: this.tool.kind === 'select' ? this.handleAt(sx, sy) : null,
      joint: this.tool.kind === 'select' ? this.c.jointAt(w.x, w.y, this.cam.px(14)) : null,
    };
    this.gesture = g;
    clearTimeout(this.longTimer);
    if (this.tool.kind === 'select' && hits.length && !g.handle) {
      this.longTimer = setTimeout(() => this.longPress(), LONG_PRESS_MS);
    }
    return true;
  }

  longPress() {
    const g = this.gesture;
    if (!g || g.type !== 'press' || !g.hits.length) return;
    const ids = this.c.connectedGroup(g.hits[0].id);
    this.select(ids, null);
    this.app.haptic?.(20);
    this.app.toast?.(`Selected ${ids.length} connected part${ids.length > 1 ? 's' : ''}. Drag to move them together.`);
    g.longPressed = true;
  }

  move(sx, sy) {
    this.cursor = this.world(sx, sy);
    const g = this.gesture;
    if (!g) {
      if (this.pending) this.app.invalidate();
      return;
    }
    if (g.type === 'press') {
      if (dist(sx, sy, g.sx, g.sy) < SLOP) return;
      clearTimeout(this.longTimer);
      this.beginDrag(g);
    }
    const w = this.world(sx, sy);
    if (g.type === 'pan') {
      this.cam.pan(sx - g.last.sx, sy - g.last.sy);
    } else if (g.type === 'move') {
      this.dragMove(g, w);
    } else if (g.type === 'rotate') {
      this.dragRotate(g, w);
    } else if (g.type === 'resize') {
      this.dragResize(g, w);
    }
    g.last = { sx, sy };
    this.app.invalidate();
  }

  beginDrag(g) {
    if (g.handle) {
      g.before = this.c.toJSON();
      g.orig = new Map(this.selectedParts().map((p) => [p.id, { ...p }]));
      if (g.handle.kind === 'rotate') {
        const ids = [...this.selection.parts];
        g.center = ids.length === 1 ? { x: g.orig.get(ids[0]).x, y: g.orig.get(ids[0]).y } : this.c.centerOf(ids);
        g.a0 = Math.atan2(g.w.y - g.center.y, g.w.x - g.center.x);
        g.type = 'rotate';
      } else {
        g.type = 'resize';
        g.axis = g.handle.axis;
        g.partId = [...this.selection.parts][0];
      }
      return;
    }
    if (this.tool.kind === 'select' && g.hits.length) {
      const top = g.hits[0];
      if (!this.selection.parts.has(top.id)) this.select([top.id], null);
      g.type = 'move';
      g.primary = top.id;
      g.before = this.c.toJSON();
      g.orig = new Map(this.selectedParts().map((p) => [p.id, { x: p.x, y: p.y }]));
      return;
    }
    g.type = 'pan';
  }

  dragMove(g, w) {
    let dx = w.x - g.w.x, dy = w.y - g.w.y;
    if (this.snapOn()) {
      const o = g.orig.get(g.primary);
      dx = snap(o.x + dx, 0.1) - o.x;
      dy = snap(o.y + dy, 0.1) - o.y;
    }
    for (const [id, o] of g.orig) {
      const p = this.c.getPart(id);
      if (p) { p.x = +(o.x + dx).toFixed(4); p.y = +(o.y + dy).toFixed(4); }
    }
  }

  dragRotate(g, w) {
    let da = normAngle(Math.atan2(w.y - g.center.y, w.x - g.center.x) - g.a0);
    const ids = [...g.orig.keys()];
    if (this.snapOn()) {
      const ref = g.orig.get(ids[0]).angle;
      da = snap(ref + da, ROTATE_SNAP) - ref;
    }
    for (const [id, o] of g.orig) {
      const p = this.c.getPart(id);
      if (p) { p.x = o.x; p.y = o.y; p.angle = o.angle; }
    }
    this.c.rotateParts(ids, da, g.center.x, g.center.y);
  }

  dragResize(g, w) {
    const p = this.c.getPart(g.partId);
    if (!p) return;
    const step = this.snapOn() ? 0.1 : 0;
    if (g.axis === 'r') {
      let r = dist(p.x, p.y, w.x, w.y);
      if (step) r = Math.max(snap(r, 0.05), 0.05);
      this.c.updatePart(p.id, { r });
    } else {
      const l = toLocal(p, w.x, w.y);
      let v = Math.abs(g.axis === 'w' ? l.x : l.y) * 2;
      if (step) v = snap(v, step);
      this.c.updatePart(p.id, { [g.axis]: v });
    }
  }

  up(sx, sy) {
    clearTimeout(this.longTimer);
    const g = this.gesture;
    this.gesture = null;
    if (!g) return;
    if (g.type === 'press') {
      if (!g.longPressed) this.tap(g);
    } else if (g.before) {
      this.app.commit(g.before);
      if (g.type === 'move') this.app.sfx?.play('drop');
    }
    this.app.invalidate();
  }

  cancel() {
    clearTimeout(this.longTimer);
    const g = this.gesture;
    this.gesture = null;
    if (g?.before) this.app.commit(g.before);
  }

  hover(sx, sy) {
    this.cursor = this.world(sx, sy);
    if (this.pending) this.app.invalidate();
  }

  // ---------------------------------------------------------------- taps
  tap(g) {
    const w = g.w;
    const tool = this.tool;
    if (tool.kind === 'part') return this.placePart(tool.type, w);
    if (tool.kind === 'joint') return this.placeConnector(tool.type, w, g.hits);
    // select tool
    // Connectors sit on top of parts, so a tap close to one selects it.
    if (g.joint) {
      this.select([], g.joint.id);
      this.app.sfx?.play('click');
      return;
    }
    if (g.hits.length) {
      // tapping the selected part again cycles to the part beneath it
      const ids = g.hits.map((p) => p.id);
      let pick = ids[0];
      if (this.selection.parts.size === 1 && ids.includes([...this.selection.parts][0])) {
        const i = ids.indexOf([...this.selection.parts][0]);
        pick = ids[(i + 1) % ids.length];
      }
      this.select([pick], null);
      this.app.sfx?.play('click');
      return;
    }
    this.clearSelection();
  }

  placePart(type, w) {
    const before = this.c.toJSON();
    let x = w.x, y = w.y;
    if (this.snapOn()) { x = snap(x, 0.1); y = snap(y, 0.1); }
    const part = this.c.addPart(type, x, y, this.app.lastProps?.(type) || {});
    this.app.commit(before);
    this.select([part.id], null);
    this.setTool({ kind: 'select' });
    this.app.sfx?.play('place');
  }

  placeConnector(type, w, hits) {
    const def = CONNECTOR_TYPES[type];
    const snapR = Math.max(0.22, this.cam.px(18));
    if (def.points === 1) {
      if (!hits.length) {
        this.app.toast?.(`Tap on a part, or where two parts overlap, to add a ${def.label}.`);
        return;
      }
      const two = hits.slice(0, 2);
      let pt = this.snapOn() ? this.c.snapAnchor(w.x, w.y, two, snapR) : { x: w.x, y: w.y };
      let a = two[0].id, b = two[1]?.id ?? null;
      if (type === 'motor' || type === 'axle') {
        const rotor = two.length === 2 ? (two.find((p) => partShape(p) === 'circle') || two[0]) : null;
        if (rotor) {
          a = two.find((p) => p !== rotor).id;
          b = rotor.id;
          if (partShape(rotor) === 'circle') pt = { x: rotor.x, y: rotor.y };
        }
      }
      if (b === null && !this.pinsAllowed(pt)) {
        this.app.toast?.(this.pinRefusal());
        return;
      }
      const before = this.c.toJSON();
      const j = this.c.addJoint(type, a, b, pt, this.app.lastProps?.(type) || {});
      this.app.commit(before);
      this.select([], j.id);
      this.app.sfx?.play('snap');
      if (b === null) this.app.toast?.(`${def.label} pinned to the background.`);
      return;
    }
    // two-point connectors
    const part = hits[0] || null;
    let pt = part ? (this.snapOn() ? this.c.snapAnchor(w.x, w.y, [part], snapR) : { x: w.x, y: w.y })
      : (this.snapOn() ? { x: snap(w.x, 0.1), y: snap(w.y, 0.1) } : { x: w.x, y: w.y });
    if (!this.pending) {
      if (!part && !this.pinsAllowed(pt)) {
        this.app.toast?.(this.pinRefusal());
        return;
      }
      this.pending = { type, a: part ? part.id : null, point: pt };
      this.app.toast?.('Now tap where the other end goes.');
      this.app.sfx?.play('click');
      this.app.invalidate();
      return;
    }
    const other = hits.find((p) => p.id !== this.pending.a) || null;
    if (other && other !== part) {
      pt = this.snapOn() ? this.c.snapAnchor(w.x, w.y, [other], snapR) : { x: w.x, y: w.y };
    }
    const bId = other ? other.id : null;
    if (bId === null && this.pending.a === null) {
      this.app.toast?.('At least one end must be on a part.');
      return;
    }
    if (bId === null && !this.pinsAllowed(pt)) {
      this.app.toast?.(this.pinRefusal());
      return;
    }
    if (dist(pt.x, pt.y, this.pending.point.x, this.pending.point.y) < 0.1) {
      this.app.toast?.('The ends are too close together.');
      return;
    }
    const before = this.c.toJSON();
    const j = this.c.addJoint(type, this.pending.a, bId, this.pending.point, this.app.lastProps?.(type) || {}, pt);
    this.pending = null;
    this.app.commit(before);
    this.select([], j.id);
    this.app.sfx?.play('snap');
  }

  // ---------------------------------------------------------------- actions (toolbar / sheet)
  deleteSelection() {
    const before = this.c.toJSON();
    if (this.selection.joint) this.c.removeJoint(this.selection.joint);
    if (this.selection.parts.size) this.c.removeParts([...this.selection.parts]);
    this.app.commit(before);
    this.clearSelection();
    this.app.sfx?.play('delete');
  }

  duplicateSelection() {
    if (!this.selection.parts.size) return;
    const before = this.c.toJSON();
    const ids = this.c.duplicate([...this.selection.parts], 0.6, 0.6);
    this.app.commit(before);
    this.select(ids, null);
    this.app.sfx?.play('place');
  }

  rotateSelection(deg) {
    if (!this.selection.parts.size) return;
    const before = this.c.toJSON();
    const ids = [...this.selection.parts];
    if (ids.length === 1) {
      const p = this.c.getPart(ids[0]);
      const target = this.snapOn() ? snap(p.angle + deg * DEG, ROTATE_SNAP) : p.angle + deg * DEG;
      this.c.rotateParts(ids, target - p.angle, p.x, p.y);
    } else {
      this.c.rotateParts(ids, deg * DEG);
    }
    this.app.commit(before);
  }

  selectConnected() {
    const ids = [...this.selection.parts];
    if (!ids.length) return;
    const all = new Set();
    for (const id of ids) for (const g of this.c.connectedGroup(id)) all.add(g);
    this.select([...all], null);
  }

  selectAll() {
    this.select(this.c.parts.map((p) => p.id), null);
  }

  arrange(where) {
    const ids = [...this.selection.parts];
    if (ids.length !== 1) return;
    const before = this.c.toJSON();
    if (where === 'front') this.c.bringToFront(ids[0]);
    else this.c.sendToBack(ids[0]);
    this.app.commit(before);
  }

  /** Live property edit (sliders): call repeatedly, then commitLive(). */
  livePatch(target, id, patch) {
    if (!this.live) this.live = this.c.toJSON();
    if (target === 'part') this.c.updatePart(id, patch);
    else this.c.updateJoint(id, patch);
    this.app.invalidate();
  }

  commitLive() {
    if (!this.live) return;
    const before = this.live;
    this.live = null;
    this.app.commit(before);
  }

  /** One-shot property edit (toggles, selects). */
  patch(target, id, patch) {
    this.commitLive();
    const before = this.c.toJSON();
    if (target === 'part') this.c.updatePart(id, patch);
    else this.c.updateJoint(id, patch);
    this.app.commit(before);
    this.app.rememberProps?.(target === 'part' ? this.c.getPart(id) : this.c.getJoint(id), patch);
  }

  /** Nudge selection by screen-aligned arrow keys (desktop). */
  nudge(dx, dy) {
    if (!this.selection.parts.size) return;
    const before = this.c.toJSON();
    this.c.moveParts([...this.selection.parts], dx, dy);
    this.app.commit(before);
  }
}

export { PART_TYPES, clamp };
