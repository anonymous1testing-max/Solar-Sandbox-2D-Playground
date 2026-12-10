// Solar Sandbox: Space — draws a frame.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Two stacked canvases:
//  * WebGL: the sky (stars, or a lit atmosphere when you stand in one) and
//    every world as a textured, lit sphere.
//  * 2D on top: the ground you stand on (when a world fills the screen it is
//    drawn as its real terrain profile instead of a sphere), orbits, labels,
//    the astronaut and placement previews.
//
// Everything is at true scale. Worlds too small to see get a dot and a label
// so you can still find them.

import { clamp, TAU } from '../core/units.js';
import { GlobeRenderer, viewMatrix } from './globe.js';
import { TextureStore } from './textures.js';
import { surfaceOf } from '../physics/explorer.js';
import { hasSolidSurface, skyColor, atmosphereTop, isFluidWorld, interiorAt, cloudTint, glowColor, starColor } from '../world/terrain.js';
import { hash01 } from '../world/noise.js';
import { habitableZone } from '../world/habitable.js';
import { drawClouds } from './clouds.js';
import { waterFrame, drawWaterBack, drawWaterFront } from './water.js';
import { drawModels } from './models.js';
import { drawImpacts } from './impacts.js';
import { drawMeteors } from './meteors.js';
import { drawScorches, drawSpecials, drawFlashes } from './specials.js';
import { drawUnderground, drawSurfaceFeatures } from './ground.js';
import { groundMaterial } from '../world/features.js';

export const PROFILE_PX = 1800; // above this on-screen radius the real terrain line is drawn
export const GLOBE_MAX_PX = 3e5; // beyond this the sphere is hidden under the ground cut-away

/**
 * How far the close-up view (sky colour, ground cut-away, side-on clouds)
 * has faded in, 0..1, for a world drawn rpx pixels in radius. It starts at
 * PROFILE_PX, where the cut-away is first drawn, so nothing pops in or out
 * as you zoom; it is complete at 5x that.
 */
export function nearFade(rpx) {
  return clamp(Math.log10(rpx / PROFILE_PX) / 0.7, 0, 1);
}

function rgb(c, k = 1) {
  return `rgb(${Math.round(clamp(c[0] * k, 0, 255))},${Math.round(clamp(c[1] * k, 0, 255))},${Math.round(clamp(c[2] * k, 0, 255))})`;
}

function hexRgb(c) {
  const n = parseInt((c || '#888888').replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export class Scene {
  constructor(glCanvas, canvas, camera) {
    this.camera = camera;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.textures = new TextureStore();
    try {
      this.gl = new GlobeRenderer(glCanvas);
    } catch (e) {
      this.gl = null; // fall back to flat-shaded discs
      glCanvas.style.display = 'none';
      console.warn('WebGL2 not available, using simple drawing:', e.message);
    }
    this.effects = [];
    this.showLabels = true;
    this.showOrbits = true;
    this.selected = null;
    this.ghost = null; // a world being placed or dragged: { body, frame, arrow, outline }
    this.stats = { bodies: 0, profile: null };
  }

  resize(w, h, dpr) {
    this.camera.resize(w, h, dpr);
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W; this.canvas.height = H;
    }
    if (this.gl) this.gl.resize(w, h, dpr);
  }

  /** The star lighting a body: the brightest-looking star (L ∝ M^3.5 / d²). */
  starFor(sys, b) {
    let best = null, score = 0;
    for (const s of sys.bodies) {
      if (s.kind !== 'star' || s === b) continue;
      const d2 = (s.x - b.x) ** 2 + (s.y - b.y) ** 2 || 1;
      const sc = s.gm ** 3.5 / d2;
      if (sc > score) { score = sc; best = s; }
    }
    return best;
  }

  lightDir(sys, b) {
    const s = this.starFor(sys, b);
    if (!s) return [0.6, 0.8, 0];
    const dx = s.x - b.x, dy = s.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    return [dx / d, dy / d, 0];
  }

  /**
   * The world whose air the camera centre is in, if any. A centre inside the
   * planet (looking at the whole globe from space) does not count, so the sky
   * only turns blue when you are really down in the atmosphere.
   */
  groundBody(sys) {
    const cam = this.camera;
    const [cx, cy] = cam.toWorldRel(cam.w / 2, cam.h / 2);
    const rx = cam.ref ? cam.ref.x : 0, ry = cam.ref ? cam.ref.y : 0;
    let best = null, bestAlt = Infinity;
    for (const b of sys.bodies) {
      if (!b.atmo) continue;
      const d = Math.hypot(cx + rx - b.x, cy + ry - b.y);
      const alt = d - b.radius;
      // Below −12 km you are inside the world, not standing in its air.
      if (alt < -12e3 && b.kind !== 'gas' && b.kind !== 'iceGiant' && b.kind !== 'star') continue;
      if (alt < -b.radius * 0.2 && !isFluidWorld(b)) continue;
      if (alt > atmosphereTop(b)) continue;
      if (alt < bestAlt) { bestAlt = alt; best = b; }
    }
    if (!best) return null;
    return { body: best, alt: bestAlt };
  }

  draw(game, realDt) {
    const { sys, explorer } = game;
    const cam = this.camera;
    const ctx = this.ctx;
    const W = cam.w, H = cam.h, dpr = cam.dpr;
    const view = viewMatrix(cam.rot, cam.tilt);

    // ---- sky ----------------------------------------------------------
    const gb = this.groundBody(sys);
    let top = [0.004, 0.006, 0.02], horizon = [0.01, 0.012, 0.035], stars = 1, down = [0, -1];
    if (gb) {
      const b = gb.body;
      const [sx, sy] = cam.toScreen(b, 0, 0);
      const dx = sx - W / 2, dy = -(sy - H / 2);
      const dl = Math.hypot(dx, dy) || 1;
      down = [dx / dl, dy / dl];
      const light = this.lightDir(sys, b);
      // "Up" at the camera centre in world terms.
      const c = Math.cos(cam.rot), s = Math.sin(cam.rot);
      const ux = -(down[0] * c - down[1] * s), uy = -(down[0] * s + down[1] * c);
      const sunUp = b.kind === 'star' ? 1 : ux * light[0] + uy * light[1];
      const inside = gb.alt < 0 && isFluidWorld(b);
      const alt = inside ? gb.alt : Math.max(0, gb.alt);
      const sk = skyColor(b, alt, sunUp).map((v) => v / 255);
      this.skyRgb = skyColor(b, 0, sunUp);
      // Inside a giant, "down" is towards the hotter, darker (or glowing) depths.
      const hz = b.kind === 'star'
        ? (inside ? starColor(b, Math.max(0, 1 + (alt - b.radius * 0.05) / b.radius)) : glowColor(b.temp ? b.temp.day : 5772)).map((v) => v / 255)
        : inside
          ? skyColor(b, alt - b.atmo.H, sunUp).map((v) => v / 255)
          : skyColor(b, Math.max(0, alt - b.atmo.H), sunUp).map((v) => Math.min(1, (v / 255) * 1.1 + 0.03));
      // Fade the sky in smoothly as you zoom down to the ground: none while the
      // whole globe fits on screen, full once it is ~5× wider than the screen.
      const rpx = b.radius * cam.scale;
      const k = nearFade(rpx);
      top = top.map((v, i) => v + (sk[i] - v) * k);
      horizon = horizon.map((v, i) => v + (hz[i] - v) * k);
      stars = inside ? 0 : clamp(1 - ((sk[0] + sk[1] + sk[2]) * 255 / 160) * k, 0, 1);
    }
    this.ground = gb;
    this.sky = { top, horizon, stars };
    if (this.gl) {
      this.gl.begin({ top, horizon, down, stars }, cam.rot);
    }

    // ---- globes -------------------------------------------------------
    const items = [];
    const wanted = [];
    const P = [0, 0];
    for (const b of sys.bodies) {
      cam.toScreen(b, 0, 0, P);
      const rpx = b.radius * cam.scale;
      const ext = rpx * (b.kind === 'star' ? 4 : b.rings ? b.rings.outer : 1.1) + 2;
      const on = P[0] + ext > 0 && P[0] - ext < W && P[1] + ext > 0 && P[1] - ext < H;
      const zv = -Math.sin(cam.tilt) * ((b.x - cam.cx) * -Math.sin(cam.rot) + (b.y - cam.cy) * Math.cos(cam.rot));
      items.push({ b, sx: P[0], sy: P[1], rpx, on, zv });
      if (on && rpx > 1.5) wanted.push({ body: b, px: rpx });
    }
    // A planet still being placed is drawn as the real thing.
    const gb0 = this.ghost?.body;
    if (gb0 && !sys.bodies.includes(gb0)) {
      cam.toScreen(gb0, 0, 0, P);
      const rpx = gb0.radius * cam.scale;
      items.push({ b: gb0, sx: P[0], sy: P[1], rpx, on: true, zv: 1e30, ghost: true });
      if (rpx > 1.5) wanted.unshift({ body: gb0, px: rpx });
    }
    wanted.sort((a, b) => b.px - a.px);
    this.textures.update(wanted, game.textureBudget ?? 6);
    // Now and then free GPU copies of maps that were replaced (edits, removed worlds).
    this.frameNo = (this.frameNo || 0) + 1;
    if (this.gl && this.frameNo % 180 === 0) this.gl.prune(this.textures.liveKeys());
    items.sort((a, b) => a.zv - b.zv);
    const profiles = [];
    for (const it of items) {
      if (!it.on || it.rpx < 0.4) continue;
      if (it.rpx > PROFILE_PX) profiles.push(it);
      if (it.rpx > GLOBE_MAX_PX) continue;
      if (this.gl) {
        this.gl.drawBody({
          body: it.b, sx: it.sx, sy: it.sy, rpx: Math.max(it.rpx, 0.6), view,
          spin: sys.spinAngle(it.b), light: this.lightDir(sys, it.b),
          tex: this.textures.best(it.b), time: (sys.t / 86400 / 40) % 1,
          // Zoomed in, the side-on sky and cloud layers take over from the
          // globe's limb glow and stretched cloud map (same fade as the sky).
          near: nearFade(it.rpx),
        });
      }
    }

    // ---- 2D overlay ---------------------------------------------------
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!this.gl) this.drawFallback(ctx, sys, items, top);
    this.waters = [];
    for (const it of profiles) this.drawProfile(ctx, sys, it.b);
    for (const it of profiles) drawClouds(this, ctx, sys, it.b);
    this.stats.profile = profiles.length ? profiles[0].b.id : null;
    if (this.showOrbits) this.drawOrbits(ctx, sys, game);
    if (this.ground && isFluidWorld(this.ground.body) && this.ground.alt < 60e3) this.drawFluid(ctx, sys, this.ground.body, explorer);
    if (game.modelFx) drawScorches(this, ctx, sys, game.modelFx);
    if (game.models) drawModels(this, ctx, sys, game.models, game.modelFx);
    if (game.impactFx) drawImpacts(this, ctx, sys, game.impactFx);
    if (game.models) drawSpecials(this, ctx, sys, game.modelFx, game.models);
    if (game.meteors) drawMeteors(this, ctx, sys, game.meteors);
    if (explorer && explorer.home) this.drawExplorer(ctx, sys, explorer);
    // The near side of the sea, over anything swimming or sunk in it.
    for (const w of this.waters) drawWaterFront(this, ctx, w.W, w.fill);
    this.drawEffects(ctx, sys, realDt);
    if (this.showLabels) this.drawLabels(ctx, items.filter((i) => !i.ghost), game);
    if (this.ghost) this.drawGhost(ctx, sys, this.ghost);
    if (game.sling) this.drawSling(ctx, game);
    drawFlashes(this, ctx, sys, game.modelFx);
    this.stats.bodies = items.filter((i) => i.on).length;
  }

  drawFallback(ctx, sys, items, top) {
    ctx.fillStyle = rgb(top.map((v) => v * 255));
    ctx.fillRect(0, 0, this.camera.w, this.camera.h);
    for (const it of items) {
      if (!it.on || it.rpx < 0.4 || it.rpx > GLOBE_MAX_PX) continue;
      const l = this.lightDir(sys, it.b);
      const c = hexRgb(it.b.color);
      const g = ctx.createRadialGradient(it.sx + l[0] * it.rpx * 0.5, it.sy - l[1] * it.rpx * 0.5, 0, it.sx, it.sy, it.rpx);
      g.addColorStop(0, rgb(c, it.b.kind === 'star' ? 1.2 : 1.1));
      g.addColorStop(1, rgb(c, it.b.kind === 'star' ? 0.9 : 0.12));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(it.sx, it.sy, Math.max(0.6, it.rpx), 0, TAU);
      ctx.fill();
    }
  }

  /** Inertial angle range (around body b) covering the screen. */
  visibleAngles(b) {
    const cam = this.camera;
    const pts = [[0, 0], [cam.w, 0], [cam.w, cam.h], [0, cam.h], [cam.w / 2, 0], [cam.w, cam.h / 2], [cam.w / 2, cam.h], [0, cam.h / 2]];
    const rx = cam.ref ? cam.ref.x - b.x : 0, ry = cam.ref ? cam.ref.y - b.y : 0;
    const [cx, cy] = cam.toWorldRel(cam.w / 2, cam.h / 2);
    const mid = Math.atan2(cy + ry, cx + rx);
    const dc = Math.hypot(cx + rx, cy + ry);
    if (dc < cam.span * 1.5) return [mid - Math.PI, mid + Math.PI];
    let lo = 0, hi = 0;
    for (const [sx, sy] of pts) {
      const [x, y] = cam.toWorldRel(sx, sy);
      let a = Math.atan2(y + ry, x + rx) - mid;
      a = ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
      lo = Math.min(lo, a); hi = Math.max(hi, a);
    }
    const pad = (hi - lo) * 0.08 + 1e-9;
    return [mid + lo - pad, mid + hi + pad];
  }

  /** A world big on screen: draw its real ground line, filled below. */
  drawProfile(ctx, sys, b) {
    const cam = this.camera;
    const [a0, a1] = this.visibleAngles(b);
    const n = Math.round(clamp(cam.w / 2.5, 80, 420));
    const solid = hasSolidSurface(b);
    const s = solid ? surfaceOf(b) : null;
    const spin = sys.planarAngle(b);
    const arc = ((a1 - a0) * b.radius) / n;
    const minLambda = Math.max(0.6, arc * 1.5);
    const light = this.lightDir(sys, b);
    const pts = new Float64Array((n + 1) * 2);
    const hs = new Float64Array(n + 1);
    const lit = new Float32Array(n + 1);
    const P = [0, 0];
    for (let i = 0; i <= n; i++) {
      const th = a0 + ((a1 - a0) * i) / n;
      const h = solid ? s.heightAt(th - spin, minLambda) : 0;
      hs[i] = h;
      const r = b.radius + h;
      cam.toScreen(b, r * Math.cos(th), r * Math.sin(th), P);
      pts[i * 2] = P[0]; pts[i * 2 + 1] = P[1];
      const sunUp = Math.cos(th) * light[0] + Math.sin(th) * light[1];
      lit[i] = b.kind === 'star' ? 1 : clamp(0.18 + sunUp * 2.2, 0.12, 1);
    }
    // Deep points to close the ground polygon off-screen (below the lowest ground seen).
    let minH = Infinity;
    for (let i = 0; i <= n; i++) minH = Math.min(minH, hs[i]);
    const deep = Math.max(0, b.radius + Math.min(0, minH) - cam.span * 3);
    const D0 = cam.toScreen(b, deep * Math.cos(a1), deep * Math.sin(a1), [0, 0]);
    const D1 = cam.toScreen(b, deep * Math.cos(a0), deep * Math.sin(a0), [0, 0]);
    const midI = n >> 1;
    let base;
    // Cut-away ground: the bedrock colour, not whatever lies on top (snow, sand).
    if (solid) base = groundMaterial(s, hs[midI], s.color(hs[midI], 0, 0.5)).rock;
    else base = hexRgb(b.color);
    const shade = lit[midI];
    // From far away the textured globe underneath shows through; the solid
    // cut-away fades in as you come down to the ground.
    const rpx = b.radius * cam.scale;
    // Fades in together with the sky (see draw), so the ground you stand on
    // never turns into whatever the globe shows at its edge.
    const fill = nearFade(rpx);
    const sx = pts[midI * 2], sy = pts[midI * 2 + 1];
    const dmx = (D0[0] + D1[0]) / 2, dmy = (D0[1] + D1[1]) / 2;
    const dl = Math.hypot(dmx - sx, dmy - sy) || 1;
    const gx = sx + ((dmx - sx) / dl) * Math.min(dl, cam.h), gy = sy + ((dmy - sy) / dl) * Math.min(dl, cam.h);
    ctx.save();
    ctx.globalAlpha = solid ? fill : Math.max(fill, 0.35);
    const path = new Path2D();
    path.moveTo(pts[0], pts[1]);
    for (let i = 1; i <= n; i++) path.lineTo(pts[i * 2], pts[i * 2 + 1]);
    path.lineTo(D0[0], D0[1]);
    path.lineTo(D1[0], D1[1]);
    path.closePath();
    if (solid) {
      const g = ctx.createLinearGradient(sx, sy, gx, gy);
      g.addColorStop(0, rgb(base, 0.25 + 0.6 * shade));
      g.addColorStop(0.15, rgb(base, 0.2 + 0.45 * shade));
      g.addColorStop(1, rgb(base, 0.12 + 0.2 * shade));
      ctx.fillStyle = g;
      ctx.fill(path);
    } else {
      // Gas giant or star: no ground, only ever-thicker cloud.
      const g = ctx.createLinearGradient(sx, sy, gx, gy);
      g.addColorStop(0, `rgba(${base[0]},${base[1]},${base[2]},${b.kind === 'star' ? 1 : 0.5})`);
      g.addColorStop(0.25, `rgba(${Math.round(base[0] * 0.6)},${Math.round(base[1] * 0.6)},${Math.round(base[2] * 0.6)},0.9)`);
      g.addColorStop(1, b.kind === 'star' ? 'rgb(255,250,230)' : 'rgb(25,14,8)');
      ctx.fillStyle = g;
      ctx.fill(path);
    }
    ctx.restore();
    const prof = { b, s, a0, a1, n, pts, hs, lit, spin, path, fill, sky: this.skyRgb };
    if (solid && fill > 0.02) drawUnderground(this, ctx, prof);
    // Coloured surface band along the top: what the ground is made of.
    if (solid) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const bandPx = clamp(cam.scale * 0.6, 3, 14);
      ctx.lineWidth = bandPx;
      for (let i = 0; i < n; i++) {
        const h = (hs[i] + hs[i + 1]) / 2;
        const c = s.color(h, 0, 0.5);
        ctx.strokeStyle = rgb(c, lit[i]);
        ctx.beginPath();
        ctx.moveTo(pts[i * 2], pts[i * 2 + 1]);
        ctx.lineTo(pts[i * 2 + 2], pts[i * 2 + 3]);
        ctx.stroke();
      }
      // The sea: real waves, surf and depth colour once you are close.
      if (s.sea) {
        const Wt = waterFrame(this, sys, prof);
        if (Wt) {
          drawWaterBack(this, ctx, Wt, fill);
          this.waters.push({ W: Wt, fill });
        }
      }
      this.stats.features = drawSurfaceFeatures(this, ctx, sys, prof);
      if (b.scorch > 0.01) drawMolten(ctx, prof, b.scorch, fill);
    }
  }

  drawOrbits(ctx, sys, game) {
    const cam = this.camera;
    const hier = game.hier || sys.hierarchy();
    ctx.lineWidth = 1.2;
    for (const b of sys.bodies) {
      const h = hier.get(b);
      if (!h || !h.parent) continue;
      this.drawConic(ctx, h.parent, b.x - h.parent.x, b.y - h.parent.y, b.vx - h.parent.vx, b.vy - h.parent.vy,
        h.parent.gm + b.gm, b === this.selected ? 'rgba(255,255,255,0.85)' : hexA(b.color, 0.45), false);
    }
    const ex = game.explorer;
    if (ex && ex.home && !ex.grounded && ex.alive) {
      const o = ex.orbitInfo();
      if (o.bound ? o.apoapsis > 1000 : true) {
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 2;
        this.drawConic(ctx, ex.home, ex.px, ex.py, ex.vx, ex.vy, ex.home.gm, 'rgba(120,220,255,0.9)', true);
        ctx.setLineDash([]);
      }
    }
  }

  /** Draw the Kepler orbit of a relative state around `p`. */
  drawConic(ctx, p, rx, ry, vx, vy, mu, color, markers) {
    const cam = this.camera;
    const r = Math.hypot(rx, ry);
    const v2 = vx * vx + vy * vy;
    const hz = rx * vy - ry * vx;
    const ex = ((v2 - mu / r) * rx - (rx * vx + ry * vy) * vx) / mu;
    const ey = ((v2 - mu / r) * ry - (rx * vx + ry * vy) * vy) / mu;
    const e = Math.hypot(ex, ey);
    const pSemi = (hz * hz) / mu; // semi-latus rectum
    if (!(pSemi > 0)) return;
    const w = e > 1e-9 ? Math.atan2(ey, ex) : Math.atan2(ry, rx);
    const size = (e < 1 ? pSemi / (1 - e * e) : r) * cam.scale;
    if (size < 4 || size > 4e5) return;
    const sgn = hz >= 0 ? 1 : -1;
    let fMin = -Math.PI, fMax = Math.PI;
    if (e >= 1) {
      const lim = Math.acos(-1 / e) * 0.97;
      fMin = -lim; fMax = lim;
    }
    const N = 200;
    const P = [0, 0];
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const f = fMin + ((fMax - fMin) * i) / N;
      const rr = pSemi / (1 + e * Math.cos(f));
      const a = w + sgn * f;
      cam.toScreen(p, rr * Math.cos(a), rr * Math.sin(a), P);
      if (i === 0) ctx.moveTo(P[0], P[1]); else ctx.lineTo(P[0], P[1]);
    }
    ctx.stroke();
    if (markers && e < 1) {
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(160,230,255,0.95)';
      for (const [f, label] of [[0, 'Pe'], [Math.PI, 'Ap']]) {
        const rr = pSemi / (1 + e * Math.cos(f));
        const a = w + sgn * f;
        cam.toScreen(p, rr * Math.cos(a), rr * Math.sin(a), P);
        ctx.beginPath();
        ctx.arc(P[0], P[1], 3.5, 0, TAU);
        ctx.fill();
        ctx.fillText(label, P[0] + 6, P[1] - 6);
      }
    }
  }

  /**
   * Haze, droplets and ice crystals drifting with a giant's air, so you can
   * see yourself sink through it. They are fixed in the turning fluid, on
   * grids that double in size as you zoom out (two levels cross-fading).
   */
  drawFluid(ctx, sys, b, ex) {
    const cam = this.camera;
    const [cx, cy] = cam.toWorldRel(cam.w / 2, cam.h / 2);
    const rx = (cam.ref ? cam.ref.x : 0) + cx - b.x, ry = (cam.ref ? cam.ref.y : 0) + cy - b.y;
    const spin = sys.planarAngle(b);
    const c0 = Math.cos(-spin), s0 = Math.sin(-spin);
    const fx = rx * c0 - ry * s0, fy = rx * s0 + ry * c0; // body-fixed
    const reach = Math.hypot(cam.w, cam.h) / cam.scale / 2;
    if (b.kind === 'star') return this.drawPlasmaCells(ctx, sys, b, fx, fy, reach, spin);
    const { p, T } = interiorAt(b, Math.hypot(rx, ry));
    const tint = cloudTint(b, p);
    const glow = clamp((T - 900) / 3000, 0, 1);
    let col = tint || [200, 190, 170];
    if (glow > 0) col = col.map((v, i) => v + (glowColor(T)[i] - v) * glow);
    const dens = tint ? 1 : 0.45;
    // Streak along your motion through the fluid.
    let sx = 0, sy = 0;
    if (ex && ex.home === b && !ex.grounded) {
      const w = sys.planarSpin(b);
      const vx = ex.vx + w * ex.py, vy = ex.vy - w * ex.px;
      // Where a fixed speck appears to go in the next 1/15 s: opposite your motion.
      const A = cam.toScreen(b, ex.px, ex.py, [0, 0]);
      const B = cam.toScreen(b, ex.px - vx / 15, ex.py - vy / 15, [0, 0]);
      sx = B[0] - A[0]; sy = B[1] - A[1];
      const l = Math.hypot(sx, sy);
      if (l > 60) { sx *= 60 / l; sy *= 60 / l; }
    }
    const lv = Math.log2(cam.span / 7);
    const base = Math.floor(lv), frac = lv - base;
    const P = [0, 0];
    const cs = Math.cos(spin), ss = Math.sin(spin);
    ctx.save();
    ctx.lineCap = 'round';
    for (const [level, wgt] of [[base, 1 - frac], [base + 1, 1]]) {
      const L = 2 ** level;
      const alpha = wgt * dens * (level === base ? 1 : 0.6);
      if (alpha < 0.02) continue;
      const i0 = Math.floor((fx - reach) / L), i1 = Math.floor((fx + reach) / L);
      const j0 = Math.floor((fy - reach) / L), j1 = Math.floor((fy + reach) / L);
      if ((i1 - i0) * (j1 - j0) > 2500) continue;
      ctx.strokeStyle = `rgba(${col.map(Math.round).join(',')},${(0.55 * alpha).toFixed(3)})`;
      ctx.lineWidth = clamp(cam.scale * L * 0.02, 1, 3);
      ctx.beginPath();
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const hx = (i + hash01(i, j, level * 7 + 1)) * L, hy = (j + hash01(j, i, level * 7 + 2)) * L;
          const wx = hx * cs - hy * ss, wy = hx * ss + hy * cs;
          cam.toScreen(b, wx, wy, P);
          if (P[0] < -60 || P[1] < -60 || P[0] > cam.w + 60 || P[1] > cam.h + 60) continue;
          ctx.moveTo(P[0], P[1]);
          ctx.lineTo(P[0] + sx + 0.01, P[1] + sy);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Inside a star: soft glowing plasma cells (convection granules near the
   * top, a finer even glow deeper down) at two scales that blend as you zoom,
   * each slowly brightening and dimming. One cached sprite, drawn additively.
   */
  drawPlasmaCells(ctx, sys, b, fx, fy, reach, spin) {
    const cam = this.camera;
    const f = Math.hypot(fx, fy) / b.radius;
    const col = starColor(b, f);
    const key = col.join(',');
    if (this.cellKey !== key) {
      const c = this.cellSprite || (this.cellSprite = document.createElement('canvas'));
      c.width = c.height = 64;
      const x = c.getContext('2d');
      x.clearRect(0, 0, 64, 64);
      const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      const hot = col.map((v) => Math.min(255, Math.round(v * 0.5 + 140)));
      g.addColorStop(0, `rgba(${hot.join(',')},0.9)`);
      g.addColorStop(0.45, `rgba(${key},0.45)`);
      g.addColorStop(1, `rgba(${key},0)`);
      x.fillStyle = g;
      x.fillRect(0, 0, 64, 64);
      this.cellKey = key;
    }
    const conv = f > 0.713 ? 1 : 0.45; // the convection zone churns harder
    const t = sys.t;
    const lv = Math.log2(cam.span / 5);
    const base = Math.floor(lv), frac = lv - base;
    const P = [0, 0];
    const cs = Math.cos(spin), ss = Math.sin(spin);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [level, wgt] of [[base, 1 - frac], [base + 1, 1]]) {
      const L = 2 ** level;
      const i0 = Math.floor((fx - reach) / L), i1 = Math.floor((fx + reach) / L);
      const j0 = Math.floor((fy - reach) / L), j1 = Math.floor((fy + reach) / L);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 900) continue;
      const size = L * cam.scale * 1.5;
      // A cell lives for roughly as long as sound takes to cross it.
      const life = clamp(L / 7000, 0.5, 600);
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const ph = hash01(i, j, level * 7 + 3);
          const a = wgt * conv * 0.22 * (0.5 + 0.5 * Math.sin(TAU * (t / life + ph)));
          if (a < 0.02) continue;
          const hx = (i + hash01(i, j, level * 7 + 1)) * L, hy = (j + hash01(j, i, level * 7 + 2)) * L;
          cam.toScreen(b, hx * cs - hy * ss, hx * ss + hy * cs, P);
          if (P[0] < -size || P[1] < -size || P[0] > cam.w + size || P[1] > cam.h + size) continue;
          ctx.globalAlpha = a;
          ctx.drawImage(this.cellSprite, P[0] - size / 2, P[1] - size / 2, size, size);
        }
      }
    }
    ctx.restore();
  }

  drawExplorer(ctx, sys, ex) {
    const cam = this.camera;
    const [sx, sy] = cam.toScreen(ex.home, ex.px, ex.py);
    if (sx < -200 || sx > cam.w + 200 || sy < -200 || sy > cam.h + 200) return;
    const scale = cam.scale; // px per m
    const th = ex.theta;
    // Screen angle of local up.
    const ux = Math.cos(th), uy = Math.sin(th);
    const [ax, ay] = cam.toScreen(ex.home, ex.px + ux, ex.py + uy);
    const upAng = Math.atan2(ay - sy, ax - sx) + Math.PI / 2; // canvas rotation so -y is up
    this.drawPlasma(ctx, sys, ex, sx, sy, Math.max(6, scale * 1.8));
    if (scale * 1.8 < 10) {
      // Too small to see: a marker.
      ctx.save();
      ctx.translate(sx, sy);
      ctx.fillStyle = '#7fe3ff';
      ctx.strokeStyle = '#03202a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillStyle = '#d8f6ff';
      ctx.fillText('You', 9, -8);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(upAng);
    const m = scale; // 1 m in px
    const f = ex.facing || 1;
    const walk = ex.grounded ? Math.sin(ex.walkPhase) : 0.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Jetpack flame.
    if (ex.input.thrust && !ex.grounded && ex.alive) {
      ctx.save();
      ctx.translate(-0.28 * m * f, -1.0 * m);
      ctx.rotate(ex.attitude);
      const len = (0.6 + Math.random() * 0.5) * m * (ex.engine === 'rocket' ? 2 : 1);
      const g = ctx.createLinearGradient(0, 0, 0, len);
      g.addColorStop(0, 'rgba(255,255,220,0.95)');
      g.addColorStop(0.4, 'rgba(255,170,60,0.8)');
      g.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-0.12 * m, 0);
      ctx.lineTo(0.12 * m, 0);
      ctx.lineTo(0, len);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.scale(f, 1);
    // A suit hot enough to glow (above ~800 K) shades from dull red to orange.
    const glow = clamp((ex.skinT - 750) / 900, 0, 0.85);
    const gc = glowColor(ex.skinT * 1.15);
    const tint = (hex) => {
      if (glow <= 0) return hex;
      const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      return `rgb(${c.map((v, i) => Math.round(v + (gc[i] - v) * glow)).join(',')})`;
    };
    ctx.strokeStyle = tint('#d9dee6');
    ctx.lineWidth = 0.2 * m;
    // Legs.
    ctx.beginPath();
    ctx.moveTo(0.04 * m, -0.85 * m); ctx.lineTo((0.1 + 0.16 * walk) * m, -0.05 * m);
    ctx.moveTo(-0.04 * m, -0.85 * m); ctx.lineTo((-0.1 - 0.16 * walk) * m, -0.05 * m);
    ctx.stroke();
    // Backpack.
    ctx.fillStyle = tint('#9aa4b2');
    roundRect(ctx, -0.42 * m, -1.45 * m, 0.24 * m, 0.55 * m, 0.06 * m);
    ctx.fill();
    // Body.
    ctx.fillStyle = tint('#f2f4f7');
    roundRect(ctx, -0.2 * m, -1.45 * m, 0.4 * m, 0.65 * m, 0.12 * m);
    ctx.fill();
    // Arm.
    ctx.beginPath();
    ctx.moveTo(0, -1.3 * m); ctx.lineTo(0.22 * m, -0.95 * m - walk * 0.08 * m);
    ctx.stroke();
    // Helmet and visor.
    ctx.fillStyle = tint('#f2f4f7');
    ctx.beginPath(); ctx.arc(0, -1.62 * m, 0.2 * m, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e0a63a';
    ctx.beginPath(); ctx.ellipse(0.07 * m, -1.63 * m, 0.11 * m, 0.08 * m, 0, 0, TAU); ctx.fill();
    ctx.restore();
  }

  /**
   * Entry plasma: a glowing shock cap ahead of the astronaut and a wake
   * streaming behind, both scaled by the stagnation heat flux (visible from
   * ~50 kW/m², blinding at a few MW/m²). The colour follows the shock-layer
   * temperature: orange at a few km/s, white-violet at orbital speed.
   */
  drawPlasma(ctx, sys, ex, sx, sy, size) {
    const q = ex.heatFlux || 0;
    if (!ex.alive || ex.grounded || q < 5e4) return;
    const I = clamp(Math.log10(q / 5e4) / 1.6, 0, 1);
    const b = ex.home;
    const w = sys.planarSpin(b);
    const rvx = ex.vx + w * ex.py, rvy = ex.vy - w * ex.px;
    const v = Math.hypot(rvx, rvy);
    if (v < 1) return;
    const k = 1 / v;
    const [hx, hy] = this.camera.toScreen(b, ex.px + rvx * k, ex.py + rvy * k);
    const ang = Math.atan2(hy - sy, hx - sx);
    // Air plasma glows orange-pink (N₂/O); hotter (faster) shock layers whiten.
    const hot = clamp((v - 3000) / 5000, 0, 1);
    const core = [255, Math.round(200 + 50 * hot), Math.round(150 + 90 * hot)];
    const mid = [255, Math.round(120 + 40 * hot), Math.round(60 + 80 * hot)];
    const R = clamp(size * (0.55 + 0.45 * I), 8, 160); // shock cap radius, px
    const L = R * (2 + 5 * I) * (0.9 + Math.random() * 0.2);
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    // Wake: soft tapered layers, widest and faintest outside.
    for (let j = 0; j < 9; j++) {
      const f = 1 - j * 0.1;
      const wl = L * (0.55 + 0.45 * f), wr = R * f;
      const gr = ctx.createLinearGradient(0, 0, -wl, 0);
      gr.addColorStop(0, rgba(j > 5 ? core : mid, 0.09 * I));
      gr.addColorStop(1, rgba([255, 60, 40], 0));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(R * 0.1, -wr);
      ctx.bezierCurveTo(-wl * 0.3, -wr, -wl * 0.6, -wr * 0.35, -wl, 0);
      ctx.bezierCurveTo(-wl * 0.6, wr * 0.35, -wl * 0.3, wr, R * 0.1, wr);
      ctx.closePath();
      ctx.fill();
    }
    // Shock cap: a bright crescent just ahead of him.
    const cap = ctx.createRadialGradient(R * 0.3, 0, 0, R * 0.3, 0, R * 1.3);
    cap.addColorStop(0, rgba(core, 0.75 * I));
    cap.addColorStop(0.45, rgba(mid, 0.45 * I));
    cap.addColorStop(1, rgba(mid, 0));
    ctx.fillStyle = cap;
    ctx.beginPath();
    ctx.ellipse(R * 0.3, 0, R * 0.8, R * 1.3, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  drawLabels(ctx, items, game) {
    const placed = [];
    const list = items.filter((i) => i.on).sort((a, b) => b.b.gm - a.b.gm);
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const it of list) {
      const b = it.b;
      const small = it.rpx < 4;
      if (it.rpx > this.camera.h * 0.45) continue;
      if (small) {
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(it.sx, it.sy, b === this.selected ? 4.5 : 3, 0, TAU);
        ctx.fill();
      }
      if (b === this.selected) {
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(it.sx, it.sy, Math.max(9, it.rpx * (b.rings ? b.rings.outer : 1) + 6), 0, TAU);
        ctx.stroke();
      }
      const text = b.name;
      const tw = ctx.measureText(text).width;
      const lx = it.sx + Math.max(6, it.rpx * (b.rings ? b.rings.outer * 0.75 : 0.75)) + 2;
      const ly = it.sy - Math.max(6, it.rpx * 0.75);
      const rect = [lx - 2, ly - 9, tw + 4, 18];
      if (placed.some((r) => r[0] < rect[0] + rect[2] && rect[0] < r[0] + r[2] && r[1] < rect[1] + rect[3] && rect[1] < r[1] + r[3])) continue;
      placed.push(rect);
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillText(text, lx + 1, ly + 1);
      ctx.fillStyle = b === this.selected ? '#ffffff' : 'rgba(235,240,250,0.92)';
      ctx.fillText(text, lx, ly);
    }
    ctx.textBaseline = 'alphabetic';
  }

  addEffect(e) {
    this.effects.push({ ...e, age: 0 });
  }

  drawEffects(ctx, sys, dt) {
    const cam = this.camera;
    this.effects = this.effects.filter((e) => (e.age += dt) < 1.5);
    for (const e of this.effects) {
      const [sx, sy] = cam.toScreen(e.body || null, e.body ? 0 : e.x, e.body ? 0 : e.y);
      const k = e.age / 1.5;
      ctx.strokeStyle = `rgba(255,220,150,${1 - k})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sx, sy, 10 + k * 80, 0, TAU);
      ctx.stroke();
    }
  }

  /** The slingshot band, from the astronaut to your finger. */
  drawSling(ctx, game) {
    const sl = game.sling;
    const [ax, ay] = game.slingAnchor();
    const [fx, fy] = sl.finger;
    const k = clamp(sl.px / (Math.min(this.camera.w, this.camera.h) * 0.4), 0, 1.6);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(255,${Math.round(200 - k * 90)},${Math.round(120 - k * 70)},0.95)`;
    ctx.lineWidth = 5 - Math.min(3, k * 2);
    for (const off of [-7, 7]) {
      ctx.beginPath();
      ctx.moveTo(ax + off, ay);
      ctx.lineTo(fx, fy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(fx, fy, 9, 0, TAU);
    ctx.fill();
    // Arrow: the way he will fly.
    if (sl.speed > 0) {
      const dx = ax - fx, dy = ay - fy;
      const L = Math.hypot(dx, dy) || 1;
      const ex = ax + (dx / L) * 40, ey = ay + (dy / L) * 40;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ax, ay); ctx.lineTo(ex, ey);
      const ang = Math.atan2(dy, dx);
      ctx.lineTo(ex - Math.cos(ang - 0.5) * 10, ey - Math.sin(ang - 0.5) * 10);
      ctx.moveTo(ex, ey);
      ctx.lineTo(ex - Math.cos(ang + 0.5) * 10, ey - Math.sin(ang + 0.5) * 10);
      ctx.stroke();
      const v = sl.speed;
      const text = v < 1000 ? `${v.toFixed(1)} m/s` : `${(v / 1000).toFixed(2)} km/s`;
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillText(text, fx + 15, fy + 5);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, fx + 14, fy + 4);
    }
    ctx.restore();
  }

  /**
   * The world being placed (or dragged): a dashed ring round it, its orbit
   * as it would fly from here (with periapsis and apoapsis), and an arrow
   * for its starting velocity.
   */
  /** A star's habitable zone: a soft green band with dashed edges. */
  drawHabitable(ctx, star) {
    const cam = this.camera;
    const { inner, outer } = habitableZone(star);
    const [cx, cy] = cam.toScreen(star, 0, 0);
    const ri = inner * cam.scale, ro = outer * cam.scale, k = Math.max(0.05, Math.cos(cam.tilt));
    if (ro < 4) return;
    // Nearest and farthest screen points from the star (ignoring the tilt).
    const nx = clamp(cx, 0, cam.w), ny = clamp(cy, 0, cam.h);
    const dmin = Math.hypot(nx - cx, ny - cy);
    const dmax = Math.max(Math.hypot(cx, cy), Math.hypot(cam.w - cx, cy), Math.hypot(cx, cam.h - cy), Math.hypot(cam.w - cx, cam.h - cy));
    if (dmax < ri || dmin > ro) return; // the band is off screen
    ctx.save();
    ctx.fillStyle = 'rgba(70,215,120,0.13)';
    if (dmin > ri && dmax < ro) {
      ctx.fillRect(0, 0, cam.w, cam.h); // the whole view is inside it
    } else {
      ctx.beginPath();
      ctx.ellipse(cx, cy, ro, ro * k, 0, 0, TAU);
      ctx.ellipse(cx, cy, ri, ri * k, 0, 0, TAU, true);
      ctx.fill('evenodd');
      ctx.strokeStyle = 'rgba(110,230,150,0.6)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 6]);
      for (const r of [ri, ro]) { if (r > 2) { ctx.beginPath(); ctx.ellipse(cx, cy, r, r * k, 0, 0, TAU); ctx.stroke(); } }
      ctx.setLineDash([]);
      // A label on the band, above the star (or wherever the band crosses the view).
      const rm = (ri + ro) / 2;
      let lx = cx, ly = cy - rm * k;
      if (ly < 70 || ly > cam.h - 40 || lx < 40 || lx > cam.w - 40) { lx = cx; ly = cy + rm * k; }
      if (ly > 70 && ly < cam.h - 40 && lx > 40 && lx < cam.w - 40) {
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(150,240,170,0.95)';
        ctx.fillText('Habitable zone', lx, ly + 4);
      }
    }
    ctx.restore();
  }

  drawGhost(ctx, sys, gh) {
    const cam = this.camera;
    const b = gh.body;
    const [sx, sy] = cam.toScreen(b, 0, 0);
    const rpx = b.radius * cam.scale;
    if (gh.hz) for (const s of gh.hz) this.drawHabitable(ctx, s);
    const fr = gh.frame;
    if (fr) {
      const rx = b.x - fr.x, ry = b.y - fr.y, vx = b.vx - fr.vx, vy = b.vy - fr.vy;
      const h = rx * vy - ry * vx;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      if (Math.abs(h) < 1e-6 * Math.hypot(rx, ry) * Math.sqrt(fr.gm / Math.hypot(rx, ry))) {
        // No sideways speed: it will fall straight in.
        const [fx, fy] = cam.toScreen(fr, 0, 0);
        ctx.strokeStyle = 'rgba(255,170,120,0.85)';
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(fx, fy); ctx.stroke();
      } else {
        this.drawConic(ctx, fr, rx, ry, vx, vy, fr.gm + b.gm, 'rgba(140,225,255,0.95)', true);
      }
      ctx.setLineDash([]);
    }
    // Outline, so even a speck-sized world can be found and grabbed.
    const ring = Math.max(rpx * 1.25, 14);
    ctx.strokeStyle = gh.dragging ? 'rgba(255,220,120,0.95)' : 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(sx, sy, ring, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    if (rpx < 2.5) {
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(sx, sy, 3.5, 0, TAU); ctx.fill();
    }
    if (gh.arrow) {
      const { dir, frac } = gh.arrow; // world direction (rad), 0..1 of the arrow's full length
      const [ex, ey] = cam.toScreen(b, Math.cos(dir) / cam.scale * 50, Math.sin(dir) / cam.scale * 50);
      let ux = ex - sx, uy = ey - sy;
      const ul = Math.hypot(ux, uy) || 1;
      ux /= ul; uy /= ul;
      const len = ring + 14 + 70 * clamp(frac, 0, 1);
      const x0 = sx + ux * ring, y0 = sy + uy * ring;
      const x1 = sx + ux * len, y1 = sy + uy * len;
      ctx.strokeStyle = frac > 0 ? 'rgba(255,214,90,0.95)' : 'rgba(255,214,90,0.5)';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1 + ux * 10, y1 + uy * 10);
      ctx.lineTo(x1 - uy * 7, y1 + ux * 7);
      ctx.lineTo(x1 + uy * 7, y1 - ux * 7);
      ctx.closePath(); ctx.fill();
    }
    if (gh.label) {
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.textAlign = 'center';
      ctx.fillText(gh.label, sx, sy - ring - 8);
      ctx.textAlign = 'left';
    }
  }
}

function hexA(c, a) {
  const [r, g, b] = hexRgb(c);
  return `rgba(${r},${g},${b},${a})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Glowing rock and magma by temperature (0 dull red … 1 orange … 2 yellow-white), 0–255.
function heatRgb(t) {
  const st = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
  const mixv = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  let c = mixv([0, 0, 0], [140, 8, 0], st(0, 0.35, t));
  c = mixv(c, [255, 56, 5], st(0.3, 0.8, t));
  c = mixv(c, [255, 148, 30], st(0.75, 1.3, t));
  return mixv(c, [255, 237, 184], st(1.25, 2, t));
}

/**
 * The ground of a world a star is cooking, seen close up: the crust glows
 * along its cracks, then melts into boiling magma that spits blobs up.
 */
// Hash and smooth 1D value noise, anchored to the ground (metres along it).
const h1 = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
function vn1(x) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return (h1(i) * (1 - u) + h1(i + 1) * u) * 2 - 1;
}

/**
 * The ground of a world cooking under a star (T = its scorch, 0…1.6+): a
 * molten glow under the surface, a cracked, glowing crust that melts into
 * boiling magma, and blobs of it bursting up. Every pattern is pinned to the
 * ground itself (metres along the surface), over many scales that fade in as
 * you zoom in, so nothing slides with the camera.
 */
function drawMolten(ctx, prof, T, fill) {
  const { n, pts, path, s, a0, a1, spin, b } = prof;
  const R = b.radius;
  const t = performance.now() / 1000;
  const seed = (s.seed % 1000) * 0.37;
  const arc = ((a1 - a0) * R) / n; // metres per segment
  ctx.save();
  ctx.globalAlpha = fill;
  ctx.globalCompositeOperation = 'lighter';
  // A molten layer glowing up through the ground under the surface.
  ctx.save();
  ctx.clip(path);
  const midI = n >> 1;
  const x0 = pts[midI * 2], y0 = pts[midI * 2 + 1];
  const depth = 260 * Math.min(1.5, T);
  const nx = pts[n * 2 + 1] - pts[1], ny = -(pts[n * 2] - pts[0]);
  const nl = Math.hypot(nx, ny) || 1;
  const g = ctx.createLinearGradient(x0, y0, x0 - (nx / nl) * depth, y0 - (ny / nl) * depth);
  const c = heatRgb(0.35 + T * 0.55);
  g.addColorStop(0, `rgba(${c.map(Math.round).join(',')},${Math.min(0.9, 0.25 + T * 0.45)})`);
  g.addColorStop(1, `rgba(${c.map(Math.round).join(',')},0)`);
  ctx.fillStyle = g;
  ctx.fill(path);
  ctx.restore();
  // Scales from 8 m to ~500 km, each weighted by how well this zoom shows it.
  const oct = [];
  for (let k = 0, lam = 8; k < 9; k++, lam *= 4) {
    const w = clamp((lam / arc - 3) / 9, 0, 1);
    if (w > 0) oct.push({ lam, w, k });
  }
  const wsum = oct.reduce((a, o) => a + o.w, 0) || 1;
  // The surface itself: cracked, glowing crust, boiling where it has melted.
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const xm = (a0 + ((a1 - a0) * (i + 0.5)) / n - spin) * R; // metres along the ground
    let w = 0, crack = 0;
    for (const o of oct) {
      const q = xm / o.lam;
      w += o.w * vn1(q + seed + t * (o.k % 2 ? 0.35 : -0.28));
      crack = Math.max(crack, o.w * Math.max(0, 1 - Math.abs(vn1(q * 1.7 + seed * 3 + o.k * 7.1)) * 7));
    }
    w /= wsum;
    const tt = Math.max(crack * Math.min(1, T * 2.5), (T - 0.4) * (0.75 + 0.55 * w)) * (0.7 + 0.5 * T);
    if (tt < 0.05) continue;
    const col = heatRgb(tt);
    ctx.strokeStyle = `rgba(${col.map(Math.round).join(',')},${Math.min(1, 0.35 + tt * 0.5)})`;
    ctx.lineWidth = 3 + 10 * Math.min(1.5, tt);
    ctx.beginPath();
    ctx.moveTo(pts[i * 2], pts[i * 2 + 1]);
    ctx.lineTo(pts[i * 2 + 2], pts[i * 2 + 3]);
    ctx.stroke();
  }
  // Boiling: blobs of magma burst up from fixed vents in the ground and fall back.
  if (T > 0.9) {
    const k = Math.min(1, (T - 0.9) / 0.6);
    const span = (a1 - a0) * R;
    const lv = Math.log2(span / 22), l0 = Math.floor(lv), fr = lv - l0;
    for (const [lvl, alpha] of [[l0, 1 - fr], [l0 + 1, fr]]) {
      if (alpha < 0.02) continue;
      const cell = Math.pow(2, lvl);
      const xs = (a0 - spin) * R, xe = (a1 - spin) * R;
      for (let j = Math.floor(xs / cell); j <= Math.ceil(xe / cell); j++) {
        const hj = h1(j * 1.31 + lvl * 17.7 + seed);
        if (hj > 0.75) continue; // not every spot has a vent
        const xm = (j + h1(j * 3.7 + lvl)) * cell;
        const ph = (t * (0.5 + hj * 0.7) + hj * 9.3) % 1;
        const fi = ((xm / R + spin - a0) / (a1 - a0)) * n;
        const i = Math.floor(fi);
        if (i < 0 || i >= n) continue;
        const f = fi - i;
        const ax = pts[i * 2] + (pts[i * 2 + 2] - pts[i * 2]) * f, ay = pts[i * 2 + 1] + (pts[i * 2 + 3] - pts[i * 2 + 1]) * f;
        let ux = pts[i * 2 + 3] - pts[i * 2 + 1], uy = -(pts[i * 2 + 2] - pts[i * 2]);
        const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
        if (ux * nx + uy * ny > 0) { ux = -ux; uy = -uy; } // outward, away from the ground
        const hgt = 4 * ph * (1 - ph) * (20 + 45 * k) * (0.5 + hj * 0.8);
        const r = (2 + hj * 4) * (1 - ph * 0.6) * (0.8 + k);
        const col = heatRgb(1.1 + 0.6 * (1 - ph));
        ctx.fillStyle = `rgba(${col.map(Math.round).join(',')},${0.85 * k * alpha})`;
        ctx.beginPath();
        ctx.arc(ax + ux * hgt, ay + uy * hgt, r, 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}
