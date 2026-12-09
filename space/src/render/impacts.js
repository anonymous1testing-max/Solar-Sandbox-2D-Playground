// Solar Sandbox: Space — drawing impacts: dust, rocks, glowing cracks,
// fireballs and the flash.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { clamp, TAU } from '../core/units.js';
import { surfaceOf } from '../physics/explorer.js';

const sprites = new Map();

/** A soft round puff in one colour (cached). */
function puff(col) {
  let c = sprites.get(col);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  // (Fade to the same colour, see-through: fading to transparent black would
  // leave dark rims.)
  const clear = col.replace(/^rgb\((.*)\)$/, 'rgba($1,0)');
  g.addColorStop(0, col.replace(/^rgb\((.*)\)$/, 'rgba($1,0.9)'));
  g.addColorStop(0.4, col.replace(/^rgb\((.*)\)$/, 'rgba($1,0.55)'));
  g.addColorStop(1, clear);
  x.fillStyle = g;
  x.beginPath(); x.arc(32, 32, 32, 0, TAU); x.fill();
  if (sprites.size > 40) sprites.clear();
  sprites.set(col, c);
  return c;
}

/** "#a8977f" → a dust tone a little lighter and greyer than the ground. */
function dustTone(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0xa8977f;
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const l = (r + g + b) / 3;
  const mix = (v) => Math.round(clamp(v * 0.6 + l * 0.25 + 60, 0, 255));
  return `rgb(${mix(r)},${mix(g)},${mix(b)})`;
}

// Glowing particles: colour over their life (white-hot, orange, deep red) and brightness.
const HOT = {
  fire: { col: (t) => (t < 0.2 ? 'rgb(255,196,105)' : t < 0.5 ? 'rgb(255,118,28)' : 'rgb(165,38,10)'), a: (t) => Math.min(1, t * 10) * (1 - t) ** 1.2 * 0.5 },
  plasma: { col: (t) => (t < 0.3 ? 'rgb(255,220,150)' : t < 0.65 ? 'rgb(255,140,45)' : 'rgb(220,55,18)'), a: (t) => Math.min(1, t * 10) * (1 - t) * 0.75 },
  ember: { col: (t) => (t < 0.5 ? 'rgb(255,200,90)' : 'rgb(255,110,30)'), a: (t) => (1 - t) * 1.2 },
  spark: { col: () => 'rgb(255,255,255)', a: (t) => (1 - t) * 1.4 },
};

export function drawImpacts(scene, ctx, sys, fx) {
  if (!fx || !fx.busy) return;
  const cam = scene.camera;
  const P = [0, 0];
  const at = (b, s, y) => {
    const R = b.radius, th = s / R + sys.planarAngle(b), r = R + y;
    return cam.toScreen(b, r * Math.cos(th), r * Math.sin(th), P);
  };
  const onScreen = (pad) => P[0] > -pad && P[0] < cam.w + pad && P[1] > -pad && P[1] < cam.h + pad;
  ctx.save();

  // Glowing cracks in the ground around big craters.
  for (const c of fx.cracks) {
    const b = c.body, R = b.radius, surf = surfaceOf(b);
    const k = c.age / c.life;
    const glow = c.heat * (1 - k) ** 1.5;
    const pts = [];
    let vis = false;
    for (const [x, d] of c.pts) {
      const gh = surf.heightAt(((((x / R) % TAU) + TAU) % TAU), 2);
      at(b, x, gh - d);
      pts.push([P[0], P[1]]);
      if (onScreen(200)) vis = true;
    }
    if (!vis) continue;
    const wpx = Math.max(1, c.w * cam.scale);
    ctx.lineJoin = ctx.lineCap = 'round';
    // Dark fissure, then its glow while it is hot.
    ctx.strokeStyle = `rgba(20,12,8,${0.8 * (1 - k * 0.5)})`;
    ctx.lineWidth = wpx * 1.4;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    if (glow > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.shadowColor = `rgba(255,120,30,${glow})`;
      ctx.shadowBlur = Math.min(30, 4 + wpx * 2);
      ctx.strokeStyle = `rgba(255,${Math.round(110 + 120 * glow)},${Math.round(40 + 80 * glow)},${clamp(glow * 1.2, 0, 1)})`;
      ctx.lineWidth = Math.max(1, wpx * 0.6);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // Rocks and dust.
  for (const q of fx.p) {
    at(q.body, q.s, q.y);
    const t = q.age / q.life;
    if (q.kind === 'rock') {
      const r = Math.max(0.8, q.s0 * cam.scale);
      if (!onScreen(r)) continue;
      ctx.globalAlpha = clamp((1 - t) * 3, 0, 1);
      ctx.fillStyle = '#3b3530';
      ctx.beginPath(); ctx.arc(P[0], P[1], r, 0, TAU); ctx.fill();
      continue;
    }
    const size = q.s0 + (q.s1 - q.s0) * Math.sqrt(t);
    const hot = HOT[q.kind];
    const r = Math.max(hot ? 0.8 : 1.2, size * cam.scale);
    if (!onScreen(r)) continue;
    if (hot) {
      // Fire, plasma, embers and sparks glow (they add light).
      const a = hot.a(t);
      if (a < 0.01) continue;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(puff(q.col && q.kind === 'spark' ? q.col : hot.col(t)), P[0] - r, P[1] - r, r * 2, r * 2);
      ctx.globalCompositeOperation = 'source-over';
      continue;
    }
    if (q.kind === 'smoke' || q.kind === 'steam') {
      const a = (q.kind === 'smoke' ? 0.34 : 0.35) * Math.min(1, t * 8) * (1 - t) ** 1.2;
      if (a < 0.01) continue;
      ctx.globalAlpha = a;
      ctx.drawImage(puff(q.kind === 'steam' ? 'rgb(236,240,244)' : q.col ? (q.tone || (q.tone = dustTone(q.col).replace(/\d+/g, (v) => String(Math.round(v * 0.45))))) : 'rgb(46,42,40)'), P[0] - r, P[1] - r, r * 2, r * 2);
      continue;
    }
    const a = (q.gr ? 0.85 : 0.5) * Math.min(1, t * 12) * (1 - t) ** 1.3;
    if (a < 0.01) continue;
    ctx.globalAlpha = a;
    ctx.drawImage(puff(q.tone || (q.tone = dustTone(q.col))), P[0] - r, P[1] - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;

  // Fireballs and their shock rings.
  for (const bl of fx.blasts) {
    const t = bl.age / bl.life;
    at(bl.body, bl.s, bl.y);
    const rf = bl.R * Math.min(1, Math.sqrt(t * 4)) * cam.scale;
    if (onScreen(rf + 50)) {
      const heat = (1 - t) ** 2;
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(P[0], P[1], 0, P[0], P[1], Math.max(2, rf));
      g.addColorStop(0, `rgba(255,250,220,${0.95 * heat})`);
      g.addColorStop(0.35, `rgba(255,170,60,${0.8 * heat})`);
      g.addColorStop(1, 'rgba(160,40,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(P[0], P[1], Math.max(2, rf), 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    if (bl.air) {
      // The shock front, racing out at the speed of sound.
      const rs = bl.c * bl.age * cam.scale;
      if (rs > 2 && rs < Math.max(cam.w, cam.h) * 2) {
        ctx.strokeStyle = `rgba(255,255,255,${0.35 * (1 - t)})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(P[0], P[1], rs, Math.PI, TAU); ctx.stroke();
      }
    }
  }
  ctx.restore();

  // The flash.
  if (fx.flash > 0.01) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(255,245,225,${fx.flash})`;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }
}
