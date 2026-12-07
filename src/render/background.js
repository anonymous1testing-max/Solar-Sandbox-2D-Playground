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

/** Screen-space sky + parallax layers. ctx has the identity*dpr transform. */
export function drawSky(ctx, env, cam, w, h, time) {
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
