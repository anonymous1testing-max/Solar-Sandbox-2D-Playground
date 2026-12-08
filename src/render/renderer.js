// Solar Sandbox 2D — canvas renderer.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { drawSky, drawTerrain, drawZone, drawFlag } from './background.js';
import { drawPart, drawJoint, drawObjectBody, drawShard } from './partArt.js';
import { Camera } from './camera.js';
import { getEnvironment } from '../data/environments.js';
import { terrainFor } from '../data/challenges.js';
import { heightfieldPolygon } from '../data/environments.js';

/**
 * Endless worlds: replace the precomputed ground with one polygon sampled just
 * past the edges of the view, so the ground is seamless however far you go.
 * Samples land on whole meters (like the physics chunks) when zoomed in, and
 * on coarser power-of-two steps when zoomed far out.
 */
function visibleTerrain(polys, env, view, px) {
  if (!env.endless || !env.groundAt) return polys;
  let step = 1;
  while (step < px * 3 && step < 64) step *= 2;
  const x0 = Math.floor(view.x0 / step) * step - step;
  const x1 = Math.ceil(view.x1 / step) * step + step;
  const ground = heightfieldPolygon(x0, x1, step, env.groundAt, Math.min(view.y0, -10) - 20);
  return [ground, ...polys.filter((p) => !p.heightfield)];
}
import { toWorld } from '../core/math.js';

/** Initial poses of challenge objects, for the build-mode preview. */
export function objectPreviewBodies(def) {
  if (def.type === 'crate') return [{ role: 'crate', x: def.x, y: def.y, angle: 0, w: def.w, h: def.h }];
  if (def.type === 'ball') return [{ role: 'ball', x: def.x, y: def.y, angle: 0, r: def.r }];
  if (def.type === 'cart') {
    const out = [{ role: 'chassis', x: def.x, y: def.y, angle: 0, w: def.w, h: def.h }];
    for (const sx of [-1, 1]) out.push({ role: 'wheel', x: def.x + sx * (def.w / 2 - def.r * 0.9), y: def.y - def.h / 2, angle: 0, r: def.r });
    return out;
  }
  return [];
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.dpr = 1;
    this.width = 1;
    this.height = 1;
    this.maxDpr = 2.5;
  }

  resize(width, height, dpr) {
    this.dpr = Math.min(dpr || 1, this.maxDpr);
    this.width = width;
    this.height = height;
    this.canvas.width = Math.max(1, Math.round(width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(height * this.dpr));
    this.canvas.style.width = width + 'px';
    this.canvas.style.height = height + 'px';
  }

  render(s) {
    const { ctx, dpr } = this;
    const cam = s.camera;
    const env = s.env;
    const px = cam.px(1);
    const view = cam.viewRect();

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSky(ctx, env, cam, this.width, this.height, s.time);

    cam.applyTo(ctx, dpr);
    if (s.mode === 'build' && s.showGrid) this.drawGrid(ctx, view, px, cam.zoom);
    drawTerrain(ctx, visibleTerrain(s.terrain, env, view, px), env, px, view);

    const ch = s.challenge;
    if (ch) {
      if (s.mode === 'build' && ch.buildZone) drawZone(ctx, ch.buildZone, px, 'rgba(60,170,255,0.10)', 'rgba(40,140,230,0.85)');
      const z = ch.goal.zone;
      drawZone(ctx, z, px, s.goalDone ? 'rgba(80,220,120,0.22)' : 'rgba(255,215,64,0.14)', s.goalDone ? 'rgba(40,170,80,0.9)' : 'rgba(230,170,20,0.9)');
      const fx = (z.x0 + z.x1) / 2;
      const gy = env.groundAt ? Math.max(z.y0, Math.min(z.y1 - 2.4, env.groundAt(fx))) : z.y0;
      drawFlag(ctx, fx, ch.goal.subject === 'contraption' || !env.interior ? gy : z.y0, s.time, px);
    }

    // challenge objects
    if (ch?.objects) {
      if (s.mode === 'test' && s.sim) {
        for (const o of s.sim.objectPoses()) for (const b of o.bodies) drawObjectBody(ctx, b, o.def, px);
      } else {
        for (const def of ch.objects) for (const b of objectPreviewBodies(def)) drawObjectBody(ctx, b, def, px);
      }
    }

    if (s.mode === 'test' && s.sim) this.drawSim(ctx, s, px);
    else this.drawDesign(ctx, s, px);

    if (s.particles) s.particles.draw(ctx);

    // ---- screen-space overlays
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (s.pending) this.drawPending(ctx, s);
    if (s.handles) this.drawHandles(ctx, s.handles);
    if (s.marquee) this.drawMarquee(ctx, s.marquee);
  }

  drawGrid(ctx, view, px, zoom) {
    const step = zoom > 60 ? 0.5 : zoom > 14 ? 1 : 5;
    const x0 = Math.floor(view.x0 / step) * step, y0 = Math.floor(view.y0 / step) * step;
    ctx.lineWidth = px;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    for (let x = x0; x <= view.x1; x += step) { ctx.moveTo(x, view.y0); ctx.lineTo(x, view.y1); }
    for (let y = y0; y <= view.y1; y += step) { ctx.moveTo(view.x0, y); ctx.lineTo(view.x1, y); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.beginPath();
    const big = step * 5;
    for (let x = Math.floor(view.x0 / big) * big; x <= view.x1; x += big) { ctx.moveTo(x, view.y0); ctx.lineTo(x, view.y1); }
    for (let y = Math.floor(view.y0 / big) * big; y <= view.y1; y += big) { ctx.moveTo(view.x0, y); ctx.lineTo(view.x1, y); }
    ctx.stroke();
  }

  drawDesign(ctx, s, px) {
    const c = s.contraption;
    const sel = s.selection || { parts: new Set(), joint: null };
    for (const p of c.parts) {
      drawPart(ctx, p, p, { px, selected: sel.parts.has(p.id), invalid: s.invalidParts?.has(p.id), time: s.time });
    }
    for (const j of c.joints) {
      const pts = c.jointWorldPoints(j);
      if (j.type === 'axle') {
        const wheel = c.getPart(j.b);
        const pt = wheel ? [{ x: wheel.x, y: wheel.y }, pts[0]] : pts;
        drawJoint(ctx, j, pt, { px, selected: sel.joint === j.id, ground: j.b === null, time: s.time });
      } else {
        drawJoint(ctx, j, pts, {
          px,
          selected: sel.joint === j.id || s.invalidJoints?.has(j.id),
          ground: !j.pb && j.b === null,
          time: s.time,
        });
      }
    }
  }

  drawSim(ctx, s, px) {
    const sim = s.sim;
    for (const p of sim.contraption.parts) {
      const pose = sim.partPose(p.id);
      if (!pose) continue;
      drawPart(ctx, p, pose, { px, firing: p.type === 'thruster' && sim.isThrusterOn(p) && p.power > 0, time: s.time });
    }
    for (const j of sim.contraption.joints) {
      const pts = sim.jointPoints(j.id);
      if (!pts) continue;
      const rec = sim.joints.get(j.id);
      let angle = 0;
      if (rec && (j.type === 'motor' || j.type === 'axle')) angle = rec.joint.getBodyB().getAngle();
      drawJoint(ctx, j, pts, {
        px,
        ground: !j.pb && j.b === null,
        stress: s.showStress ? sim.jointStress(j.id) : 0,
        angle,
        time: s.time,
      });
    }
    for (const d of sim.debris) drawShard(ctx, d, px);
  }

  drawPending(ctx, s) {
    const { pending, camera } = s;
    const a = camera.worldToScreen(pending.point.x, pending.point.y);
    ctx.fillStyle = '#38c8ff';
    ctx.beginPath();
    ctx.arc(a.x, a.y, 7, 0, Math.PI * 2);
    ctx.fill();
    if (pending.cursor) {
      const b = camera.worldToScreen(pending.cursor.x, pending.cursor.y);
      ctx.strokeStyle = '#38c8ff';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  drawHandles(ctx, handles) {
    for (const h of handles) {
      if (h.line) {
        ctx.strokeStyle = 'rgba(56,200,255,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(h.line.x, h.line.y);
        ctx.lineTo(h.x, h.y);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(h.x, h.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = h.kind === 'rotate' ? '#ffffff' : '#38c8ff';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = h.kind === 'rotate' ? '#38c8ff' : '#ffffff';
      ctx.stroke();
      ctx.fillStyle = h.kind === 'rotate' ? '#1a8fc0' : '#ffffff';
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(h.kind === 'rotate' ? '⟳' : '↔', h.x, h.y + 1);
    }
  }

  drawMarquee(ctx, m) {
    ctx.fillStyle = 'rgba(56,200,255,0.12)';
    ctx.strokeStyle = 'rgba(56,200,255,0.9)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    const x = Math.min(m.x0, m.x1), y = Math.min(m.y0, m.y1);
    ctx.fillRect(x, y, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
    ctx.strokeRect(x, y, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
    ctx.setLineDash([]);
  }
}

/** Render a small preview image of a contraption. Returns a data URL (or null). */
export function renderThumbnail(contraption, environmentId, width = 192, height = 120, challenge = null) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const r = new Renderer(canvas);
  r.maxDpr = 1;
  r.resize(width, height, 1);
  const cam = new Camera();
  cam.resize(width, height);
  const b = contraption.bounds() || { x0: -4, y0: -1, x1: 4, y1: 4 };
  cam.fit({ x0: b.x0 - 0.5, y0: b.y0 - 0.5, x1: b.x1 + 0.5, y1: b.y1 + 0.5 }, 8);
  const env = getEnvironment(environmentId);
  r.render({
    mode: 'build', env, terrain: terrainFor(env.id, challenge), contraption, camera: cam, time: 0,
    selection: { parts: new Set(), joint: null }, challenge: null,
  });
  try {
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch {
    return null;
  }
}

export { toWorld };
