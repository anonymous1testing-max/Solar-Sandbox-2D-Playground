// Solar Sandbox 2D — skies, parallax scenery and terrain drawing.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { rng } from '../core/math.js';

const starCache = new Map();
function stars(seed, count) {
  if (!starCache.has(seed)) {
    const r = rng(seed);
    const list = [];
    for (let i = 0; i < count; i++) list.push({ x: r(), y: r(), s: r() * 1.4 + 0.4, tw: r() * 6 });
    starCache.set(seed, list);
  }
  return starCache.get(seed);
}

// ------------------------------------------------------------- sketchbook
// The Sketchbook world is drawn like a page in a lined notebook: ruled lines,
// a margin, pencil doodles in the sky and cross-hatched ground. Lines wobble a
// little, deterministically, so they look hand-drawn but don't shimmer.

const INK = '#37342f';
const wob = (x, seed = 0) => Math.sin(x * 1.7 + seed) * 0.6 + Math.sin(x * 4.3 + seed * 2.1) * 0.35;

/** A wobbly closed loop around (cx, cy), drawn twice for a pencil feel. */
function doodleLoop(ctx, cx, cy, rx, ry, seed, lumps = 0) {
  for (let pass = 0; pass < 2; pass++) {
    ctx.beginPath();
    const n = 40;
    for (let i = 0; i <= n + 2; i++) {
      const a = (i / n) * Math.PI * 2 + pass * 0.12;
      const bump = lumps ? Math.max(0, Math.sin(a * lumps)) * 0.28 : 0;
      const r = 1 + bump + wob(a * 2, seed + pass) * 0.03;
      const x = cx + Math.cos(a) * rx * r, y = cy + Math.sin(a) * ry * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.globalAlpha = pass ? 0.45 : 0.9;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawSketchSky(ctx, env, cam, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, env.sky[0]);
  g.addColorStop(1, env.sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Ruled lines drift slowly with the camera, like a page under the drawing.
  const gap = 30;
  const oy = ((cam.y * cam.zoom * 0.25) % gap + gap) % gap;
  ctx.strokeStyle = 'rgba(86, 140, 205, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = oy + gap * 2; y < h; y += gap) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
  // Double red margin line.
  ctx.strokeStyle = 'rgba(214, 86, 86, 0.32)';
  ctx.beginPath();
  ctx.moveTo(40, 0); ctx.lineTo(40, h);
  ctx.moveTo(44, 0); ctx.lineTo(44, h);
  ctx.stroke();

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Doodled sun: offset marker wash, ink outline, uneven rays.
  if (env.sun) {
    const sx = env.sun.x * w, sy = env.sun.y * h + 30, r = env.sun.r;
    ctx.fillStyle = 'rgba(255, 205, 60, 0.75)';
    ctx.beginPath();
    ctx.arc(sx + 3, sy + 2, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    doodleLoop(ctx, sx, sy, r, r, 3);
    ctx.beginPath();
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + 0.2;
      const r0 = r + 7, r1 = r + 15 + (i % 3) * 4;
      ctx.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0);
      ctx.lineTo(sx + Math.cos(a + 0.05) * r1, sy + Math.sin(a + 0.05) * r1);
    }
    ctx.stroke();
  }

  // Outline-only clouds drifting with slight parallax.
  ctx.strokeStyle = 'rgba(55, 52, 47, 0.55)';
  ctx.lineWidth = 1.4;
  const span = w + 360;
  for (const c of [{ x: 0.1, y: 0.3, s: 1 }, { x: 0.42, y: 0.1, s: 0.8 }, { x: 0.8, y: 0.42, s: 0.65 }]) {
    const cx = (((c.x * span - cam.x * cam.zoom * 0.08) % span) + span) % span - 180;
    const cy = c.y * h + 40;
    doodleLoop(ctx, cx, cy, 64 * c.s, 20 * c.s, c.x * 10, 5);
  }

  // Far hills: a pencil outline with soft hatching beneath.
  const par = 0.2;
  const baseY = h * 0.64 + cam.y * cam.zoom * par * 0.3;
  const hillY = (x) => {
    const wx = (x + cam.x * cam.zoom * par) / 110;
    return baseY - 34 * Math.sin(wx * 0.9) - 14 * Math.sin(wx * 2.3 + 1) + wob(wx * 3, 5);
  };
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w + 12; x += 12) ctx.lineTo(x, hillY(x));
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(120, 170, 110, 0.10)';
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.strokeStyle = 'rgba(80, 110, 70, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const shift = ((cam.x * cam.zoom * par) % 14 + 14) % 14;
  for (let x = -h - shift; x < w; x += 14) { ctx.moveTo(x, h); ctx.lineTo(x + h * 0.7, 0); }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(55, 52, 47, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let x = 0; x <= w + 12; x += 12) {
    const y = hillY(x);
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function drawSketchTerrain(ctx, polys, env, px, view) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const poly of polys) {
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
      ctx.closePath();
    };
    path();
    ctx.fillStyle = env.ground.fill;
    ctx.fill();

    // Pencil cross-hatching, clipped to the ground and to the screen.
    if (view) {
      let minY = Infinity, maxY = -Infinity;
      for (const p of poly) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
      const y0 = Math.max(minY, view.y0 - 1), y1 = Math.min(maxY, view.y1 + 1);
      if (y1 > y0) {
        ctx.save();
        path();
        ctx.clip();
        const sp = Math.max(0.28, px * 9);
        const hgt = y1 - y0;
        const start = Math.floor((view.x0 - hgt) / sp) * sp;
        ctx.strokeStyle = 'rgba(92, 74, 52, 0.30)';
        ctx.lineWidth = px * 1.2;
        ctx.beginPath();
        for (let x = start; x < view.x1 + 1; x += sp) { ctx.moveTo(x, y0); ctx.lineTo(x + hgt, y1); }
        ctx.stroke();
        // A second, lighter pass in the other direction, deeper underground.
        ctx.strokeStyle = 'rgba(92, 74, 52, 0.14)';
        ctx.beginPath();
        for (let x = start; x < view.x1 + hgt + 1; x += sp * 1.6) { ctx.moveTo(x, y0 - 1.2); ctx.lineTo(x - hgt, y1 - 1.2); }
        ctx.stroke();
        ctx.restore();
      }
    }

    // Collect the up-facing (surface) edges once.
    const surface = [];
    let run = null;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const visible = !view || !(Math.max(a.x, b.x) < view.x0 - 2 || Math.min(a.x, b.x) > view.x1 + 2);
      if (-dx / len > 0.35 && visible) {
        if (!run) { run = [a]; surface.push(run); }
        run.push(b);
      } else {
        run = null;
      }
    }
    const surfacePath = (dy = 0) => {
      ctx.beginPath();
      for (const r of surface) {
        r.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y + dy) : ctx.moveTo(p.x, p.y + dy)));
      }
    };
    // Green marker stroke, slightly off-register like a quick colouring-in.
    ctx.strokeStyle = 'rgba(110, 190, 90, 0.75)';
    ctx.lineWidth = Math.max(0.24, px * 10);
    surfacePath(-0.06);
    ctx.stroke();
    // Ink outline: whole shape thin, surface thicker.
    path();
    ctx.strokeStyle = env.ground.edge;
    ctx.lineWidth = px * 1.6;
    ctx.stroke();
    ctx.lineWidth = Math.max(px * 2.6, 0.035);
    surfacePath(0);
    ctx.stroke();
  }

  // Scribbled grass: little ink "v" and "w" strokes along the surface.
  if (view && env.groundAt) {
    ctx.strokeStyle = 'rgba(48, 110, 45, 0.85)';
    ctx.lineWidth = Math.max(px * 1.4, 0.025);
    ctx.beginPath();
    const step = 0.7;
    const start = Math.floor(view.x0 / step), end = Math.ceil(view.x1 / step);
    for (let i = start; i <= end; i++) {
      const hash = (i * 2654435761) >>> 0;
      if (hash % 5 > 1) continue;
      const x = i * step + (hash % 7) * 0.05;
      const y = env.groundAt(x);
      const t = 0.18 + (hash % 3) * 0.06;
      ctx.moveTo(x - 0.14, y + t);
      ctx.lineTo(x - 0.05, y);
      ctx.lineTo(x + 0.02, y + t * 1.2);
      ctx.lineTo(x + 0.09, y);
      ctx.lineTo(x + 0.17, y + t * 0.9);
    }
    ctx.stroke();
  }
}

/** Screen-space sky + parallax layers. ctx has the identity*dpr transform. */
export function drawSky(ctx, env, cam, w, h, time) {
  if (env.sketch) { drawSketchSky(ctx, env, cam, w, h); return; }
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, env.sky[0]);
  g.addColorStop(1, env.sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  if (env.stars) {
    const list = stars(42, 160);
    for (const s of list) {
      const x = ((s.x * w * 1.5 - cam.x * 0.6) % w + w) % w;
      const y = ((s.y * h * 1.5 + cam.y * 0.6) % h + h) % h;
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(time * 1.5 + s.tw);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, s.s, s.s);
    }
    ctx.globalAlpha = 1;
  }
  if (env.sun) {
    const sx = env.sun.x * w, sy = env.sun.y * h;
    const rg = ctx.createRadialGradient(sx, sy, env.sun.r * 0.4, sx, sy, env.sun.r * 3);
    rg.addColorStop(0, 'rgba(255,250,220,0.55)');
    rg.addColorStop(1, 'rgba(255,250,220,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(sx - env.sun.r * 3, sy - env.sun.r * 3, env.sun.r * 6, env.sun.r * 6);
    ctx.fillStyle = env.sun.color;
    ctx.beginPath();
    ctx.arc(sx, sy, env.sun.r, 0, Math.PI * 2);
    ctx.fill();
  }
  if (env.earth) {
    // A blue-and-green home planet hanging in the lunar sky
    const ex = env.earth.x * w, ey = env.earth.y * h, r = env.earth.r;
    ctx.fillStyle = '#2f6fd6';
    ctx.beginPath();
    ctx.arc(ex, ey, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#4fae5a';
    ctx.beginPath();
    ctx.ellipse(ex - r * 0.3, ey - r * 0.1, r * 0.45, r * 0.3, 0.6, 0, Math.PI * 2);
    ctx.ellipse(ex + r * 0.35, ey + r * 0.35, r * 0.3, r * 0.2, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.ellipse(ex, ey - r * 0.75, r * 0.7, r * 0.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,20,0.55)';
    ctx.beginPath();
    ctx.arc(ex + r * 0.55, ey + r * 0.2, r * 1.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (env.hills) {
    // two parallax hill bands
    for (let layer = 0; layer < 2; layer++) {
      const par = layer === 0 ? 0.15 : 0.35;
      const baseY = h * (layer === 0 ? 0.62 : 0.72) + cam.y * cam.zoom * par * 0.3;
      ctx.fillStyle = env.hills[layer];
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 20; x += 20) {
        const wx = (x + cam.x * cam.zoom * par) / 90;
        const y = baseY - 30 * Math.sin(wx * (layer ? 1.3 : 0.8)) - 18 * Math.sin(wx * 2.7 + layer);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (env.interior) {
    // panel grid that scrolls slowly
    ctx.strokeStyle = env.id === 'orbit' ? 'rgba(120,150,220,0.18)' : 'rgba(80,70,60,0.12)';
    ctx.lineWidth = 1;
    const size = 90;
    const ox = (-cam.x * cam.zoom * 0.5) % size, oy = (cam.y * cam.zoom * 0.5) % size;
    ctx.beginPath();
    for (let x = ox - size; x < w + size; x += size) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = oy - size; y < h + size; y += size) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
    if (env.id === 'orbit') {
      // round windows with stars
      ctx.fillStyle = 'rgba(10,14,30,0.9)';
      ctx.strokeStyle = 'rgba(150,170,220,0.5)';
      ctx.lineWidth = 4;
      for (let x = ox + size / 2 - size; x < w + size; x += size * 3) {
        ctx.beginPath();
        ctx.arc(x, h * 0.3, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }
}

/** World-space terrain. */
export function drawTerrain(ctx, polys, env, px, view) {
  if (env.sketch) { drawSketchTerrain(ctx, polys, env, px, view); return; }
  for (const poly of polys) {
    ctx.beginPath();
    ctx.moveTo(poly[0].x, poly[0].y);
    for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i].x, poly[i].y);
    ctx.closePath();
    ctx.fillStyle = env.ground.fill;
    ctx.fill();
    ctx.lineWidth = px * 2;
    ctx.strokeStyle = env.ground.edge;
    ctx.stroke();
    // surface band on up-facing edges
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = env.ground.top;
    ctx.lineWidth = Math.max(0.18, px * 6);
    ctx.beginPath();
    let drawing = false;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      // CCW polygon: outward normal of edge a->b is (dy, -dx)
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const upward = -dx / len > 0.35;
      const visible = !view || !(Math.max(a.x, b.x) < view.x0 - 2 || Math.min(a.x, b.x) > view.x1 + 2);
      if (upward && visible) {
        if (!drawing) { ctx.moveTo(a.x, a.y); drawing = true; }
        ctx.lineTo(b.x, b.y);
      } else {
        drawing = false;
      }
    }
    ctx.stroke();
  }
  // grass tufts for the meadow
  if (env.id === 'meadow' && view && env.groundAt) {
    ctx.strokeStyle = '#4a9a35';
    ctx.lineWidth = Math.max(px * 1.5, 0.03);
    ctx.beginPath();
    const start = Math.floor(view.x0), end = Math.ceil(view.x1);
    for (let x = start; x <= end; x++) {
      if ((x * 7919) % 3 !== 0) continue;
      const y = env.groundAt(x);
      ctx.moveTo(x - 0.12, y);
      ctx.lineTo(x - 0.18, y + 0.25);
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.02, y + 0.32);
      ctx.moveTo(x + 0.12, y);
      ctx.lineTo(x + 0.2, y + 0.22);
    }
    ctx.stroke();
  }
}

/** Dashed zone rectangle (build zone / goal zone). */
export function drawZone(ctx, z, px, fill, stroke) {
  ctx.fillStyle = fill;
  ctx.fillRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = px * 2;
  ctx.setLineDash([px * 10, px * 6]);
  ctx.strokeRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
  ctx.setLineDash([]);
}

/** Checkered goal flag on a pole. */
export function drawFlag(ctx, x, y, time, px) {
  const h = 2.4;
  ctx.strokeStyle = '#d9dde2';
  ctx.lineWidth = Math.max(px * 3, 0.07);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y + h);
  ctx.stroke();
  const fw = 1.1, fh = 0.7, n = 4, m = 3;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const wave = (k) => Math.sin(time * 4 + k * 2.2) * 0.08 * k;
      const x0 = x + (fw * i) / n, x1 = x + (fw * (i + 1)) / n;
      const y0 = y + h - fh + (fh * j) / m, y1 = y + h - fh + (fh * (j + 1)) / m;
      ctx.fillStyle = (i + j) % 2 ? '#1e1e1e' : '#ffffff';
      ctx.beginPath();
      ctx.moveTo(x0, y0 + wave(i / n));
      ctx.lineTo(x1, y0 + wave((i + 1) / n));
      ctx.lineTo(x1, y1 + wave((i + 1) / n));
      ctx.lineTo(x0, y1 + wave(i / n));
      ctx.closePath();
      ctx.fill();
    }
  }
}
