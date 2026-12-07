// Solar Sandbox 2D — procedural artwork for parts, connectors and objects.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Everything is drawn with canvas paths: no bitmap assets. Drawing happens in
// world space (meters, y up); `px` is the size of one screen pixel in meters
// so outlines stay crisp at any zoom.

import { getMaterial } from '../data/materials.js';
import { partLocalPolygon, partShape } from '../data/partTypes.js';

function polyPath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/** Material surface detail clipped to the current path. */
function materialDetail(ctx, part, mat, px, w, h) {
  const id = part.material;
  ctx.save();
  ctx.clip();
  if (id === 'wood') {
    ctx.strokeStyle = mat.colors.accent;
    ctx.lineWidth = Math.max(px * 1.2, Math.min(w, h) * 0.04);
    const lines = Math.max(2, Math.round(h / 0.12));
    for (let i = 1; i < lines; i++) {
      const y = -h / 2 + (h * i) / lines;
      ctx.beginPath();
      ctx.moveTo(-w / 2, y);
      const seed = (part.id * 7 + i * 13) % 10;
      ctx.bezierCurveTo(-w / 6, y + h * 0.03 * (seed - 5) / 5, w / 6, y - h * 0.04, w / 2, y + h * 0.02);
      ctx.stroke();
    }
    // knot
    ctx.beginPath();
    ctx.ellipse(w * (((part.id * 37) % 60) / 100 - 0.3), 0, Math.min(w, h) * 0.12, Math.min(w, h) * 0.07, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (id === 'steel') {
    ctx.fillStyle = mat.colors.accent;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(-w / 2, h / 2 - h * 0.28, w, h * 0.14);
    ctx.globalAlpha = 1;
    ctx.fillStyle = mat.colors.edge;
    const rr = Math.min(h, w) * 0.11;
    const inset = Math.min(h, w) * 0.28;
    for (const sx of [-1, 1]) {
      for (const sy of h > 0.5 ? [-1, 1] : [0]) {
        ctx.beginPath();
        ctx.arc(sx * (w / 2 - inset), sy * (h / 2 - inset), rr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (id === 'foam') {
    ctx.fillStyle = mat.colors.accent;
    const step = Math.max(0.12, Math.min(w, h) / 4);
    for (let x = -w / 2 + step / 2; x < w / 2; x += step) {
      for (let y = -h / 2 + step / 2; y < h / 2; y += step) {
        ctx.beginPath();
        ctx.arc(x + ((Math.round(y / step) % 2) * step) / 2, y, step * 0.18, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (id === 'ice' || id === 'glass') {
    ctx.strokeStyle = mat.colors.accent;
    ctx.lineWidth = Math.max(px * 2, Math.min(w, h) * 0.07);
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + w * 0.15, -h / 2);
    ctx.lineTo(-w / 2 + w * 0.15 + h * 0.6, h / 2);
    ctx.moveTo(-w / 2 + w * 0.3, -h / 2);
    ctx.lineTo(-w / 2 + w * 0.3 + h * 0.3, h / 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (id === 'rubber') {
    ctx.strokeStyle = mat.colors.accent;
    ctx.lineWidth = Math.max(px, Math.min(w, h) * 0.05);
    const step = Math.max(0.1, h * 0.8);
    for (let x = -w / 2; x < w / 2; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, -h / 2);
      ctx.lineTo(x + step * 0.5, h / 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawBoxBody(ctx, part, mat, px) {
  const w = part.w, h = part.h;
  const r = Math.min(w, h) * (part.material === 'rubber' ? 0.35 : part.material === 'steel' ? 0.12 : 0.18);
  roundRectPath(ctx, -w / 2, -h / 2, w, h, r);
  ctx.fillStyle = mat.colors.fill;
  ctx.fill();
  roundRectPath(ctx, -w / 2, -h / 2, w, h, r);
  materialDetail(ctx, part, mat, px, w, h);
  roundRectPath(ctx, -w / 2, -h / 2, w, h, r);
  ctx.lineWidth = px * 1.5;
  ctx.strokeStyle = mat.colors.edge;
  ctx.stroke();
  if (part.type === 'beam') {
    // connection holes at the ends
    const e = Math.max(0, w / 2 - h / 2);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(sx * e, 0, Math.min(h * 0.18, 0.06), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawWedge(ctx, part, mat, px) {
  const pts = partLocalPolygon(part);
  polyPath(ctx, pts);
  ctx.fillStyle = mat.colors.fill;
  ctx.fill();
  polyPath(ctx, pts);
  materialDetail(ctx, part, mat, px, part.w, part.h);
  polyPath(ctx, pts);
  ctx.lineJoin = 'round';
  ctx.lineWidth = px * 1.5;
  ctx.strokeStyle = mat.colors.edge;
  ctx.stroke();
}

function drawWheel(ctx, part, mat, px) {
  const r = part.r;
  const tire = part.material === 'rubber';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = mat.colors.fill;
  ctx.fill();
  if (tire) {
    // tread blocks
    ctx.strokeStyle = mat.colors.accent;
    ctx.lineWidth = r * 0.08;
    const n = Math.max(8, Math.round(r * 18));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82);
      ctx.lineTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98);
      ctx.stroke();
    }
  }
  const rim = tire ? r * 0.62 : r * 0.78;
  ctx.beginPath();
  ctx.arc(0, 0, rim, 0, Math.PI * 2);
  ctx.fillStyle = tire ? '#c7cdd4' : mat.colors.accent;
  ctx.globalAlpha = tire ? 1 : 0.5;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = tire ? '#7d8690' : mat.colors.edge;
  ctx.lineWidth = Math.max(px * 1.2, r * 0.05);
  ctx.stroke();
  // spokes
  ctx.lineWidth = Math.max(px * 1.5, r * 0.09);
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.15, Math.sin(a) * r * 0.15);
    ctx.lineTo(Math.cos(a) * rim * 0.92, Math.sin(a) * rim * 0.92);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
  ctx.fillStyle = '#59626c';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.strokeStyle = mat.colors.edge;
  ctx.lineWidth = px * 1.5;
  ctx.stroke();
}

function drawBall(ctx, part, mat, px) {
  const r = part.r;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = mat.colors.fill;
  ctx.fill();
  ctx.save();
  ctx.clip();
  // stripe so rotation is visible
  ctx.fillStyle = mat.colors.edge;
  ctx.globalAlpha = 0.35;
  ctx.fillRect(-r, -r * 0.12, r * 2, r * 0.24);
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(-r * 0.35, r * 0.4, r * 0.28, r * 0.16, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.strokeStyle = mat.colors.edge;
  ctx.lineWidth = px * 1.5;
  ctx.stroke();
}

function drawThruster(ctx, part, mat, px, firing, time) {
  const w = part.w, h = part.h;
  const nozzleH = h * 0.3;
  if (firing) {
    // flame below the nozzle (local -y)
    const flick = 0.8 + 0.2 * Math.sin(time * 60 + part.id) + 0.1 * Math.sin(time * 37);
    const len = h * 1.3 * flick * Math.min(2, 0.6 + part.power / 120);
    ctx.globalCompositeOperation = 'lighter';
    for (const [scale, color] of [[1, 'rgba(255,120,40,0.85)'], [0.6, 'rgba(255,220,120,0.95)']]) {
      ctx.beginPath();
      ctx.moveTo(-w * 0.32 * scale, -h / 2);
      ctx.quadraticCurveTo(0, -h / 2 - len * scale * 1.1, w * 0.32 * scale, -h / 2);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  // nozzle bell
  ctx.beginPath();
  ctx.moveTo(-w * 0.28, -h / 2 + nozzleH);
  ctx.lineTo(w * 0.28, -h / 2 + nozzleH);
  ctx.lineTo(w * 0.42, -h / 2);
  ctx.lineTo(-w * 0.42, -h / 2);
  ctx.closePath();
  ctx.fillStyle = '#4b535d';
  ctx.fill();
  ctx.strokeStyle = '#22272d';
  ctx.lineWidth = px * 1.2;
  ctx.stroke();
  // body
  const bodyH = h - nozzleH;
  roundRectPath(ctx, -w / 2, -h / 2 + nozzleH, w, bodyH, Math.min(w, bodyH) * 0.25);
  ctx.fillStyle = mat.colors.fill;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#e0563b';
  ctx.fillRect(-w / 2, -h / 2 + nozzleH + bodyH * 0.55, w, bodyH * 0.14);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(-w / 2 + w * 0.12, -h / 2 + nozzleH, w * 0.14, bodyH);
  ctx.restore();
  roundRectPath(ctx, -w / 2, -h / 2 + nozzleH, w, bodyH, Math.min(w, bodyH) * 0.25);
  ctx.strokeStyle = mat.colors.edge;
  ctx.lineWidth = px * 1.5;
  ctx.stroke();
  // nose arrow shows thrust direction
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath();
  const ay = h / 2 - bodyH * 0.18;
  ctx.moveTo(0, ay);
  ctx.lineTo(-w * 0.18, ay - bodyH * 0.2);
  ctx.lineTo(w * 0.18, ay - bodyH * 0.2);
  ctx.closePath();
  ctx.fill();
}

/**
 * Draw a part at a pose.
 * opts: { px, selected, invalid, ghost, firing, time, fixedMark }
 */
export function drawPart(ctx, part, pose, opts = {}) {
  const mat = getMaterial(part.material);
  const px = opts.px || 0.02;
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.rotate(pose.angle);
  if (opts.ghost) ctx.globalAlpha = 0.5;
  if (opts.selected || opts.invalid) {
    ctx.save();
    ctx.shadowColor = opts.invalid ? 'rgba(255,60,60,0.95)' : 'rgba(40,200,255,0.95)';
    ctx.shadowBlur = 14;
  }
  const shape = partShape(part);
  if (part.type === 'thruster') drawThruster(ctx, part, mat, px, opts.firing, opts.time || 0);
  else if (part.type === 'wheel') drawWheel(ctx, part, mat, px);
  else if (shape === 'circle') drawBall(ctx, part, mat, px);
  else if (shape === 'wedge') drawWedge(ctx, part, mat, px);
  else drawBoxBody(ctx, part, mat, px);
  if (opts.selected || opts.invalid) {
    ctx.restore();
    // crisp outline on top
    ctx.strokeStyle = opts.invalid ? '#ff4d4d' : '#38c8ff';
    ctx.lineWidth = px * 2.5;
    ctx.setLineDash([px * 6, px * 4]);
    if (shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, part.r + px * 3, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const pts = partLocalPolygon(part);
      polyPath(ctx, pts);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  if (part.fixed && opts.fixedMark !== false) {
    // small anchor badge
    const s = Math.max(px * 9, 0.08);
    ctx.rotate(-pose.angle);
    ctx.fillStyle = '#2f3a46';
    ctx.beginPath();
    ctx.arc(0, 0, s, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = s * 0.28;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.6);
    ctx.lineTo(0, -s * 0.5);
    ctx.moveTo(-s * 0.5, -s * 0.2);
    ctx.quadraticCurveTo(0, -s * 0.9, s * 0.5, -s * 0.2);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- connectors

function groundMark(ctx, x, y, px) {
  const s = Math.min(Math.max(px * 9, 0.08), 0.18);
  ctx.fillStyle = '#5a4630';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x - s, y - s * 1.3);
  ctx.lineTo(x + s, y - s * 1.3);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#5a4630';
  ctx.lineWidth = px * 1.5;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * s * 0.6, y - s * 1.3);
    ctx.lineTo(x + i * s * 0.6 - s * 0.4, y - s * 1.8);
    ctx.stroke();
  }
}

function stressColor(stress) {
  if (stress < 0.5) return null;
  const t = Math.min(1, (stress - 0.5) / 0.5);
  return `rgba(255,${Math.round(200 - 170 * t)},40,${0.4 + 0.5 * t})`;
}

/**
 * Draw a connector.
 * points: world anchor points ([p] or [p1, p2]). For axles: [wheelCenter, chassisAnchor].
 * opts: { px, selected, stress, ground: bool, angle (motor spin indicator), length, time, axisAngle }
 */
export function drawJoint(ctx, joint, points, opts = {}) {
  const px = opts.px || 0.02;
  // Pixel-sized when zoomed in, but capped in world size so glyphs never hide small parts.
  const base = Math.min(Math.max(px * 8, 0.05), 0.15);
  const [p] = points;
  ctx.save();
  const sc = stressColor(opts.stress || 0);
  if (sc) {
    ctx.fillStyle = sc;
    ctx.beginPath();
    ctx.arc(p.x, p.y, base * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  if (opts.selected) {
    ctx.strokeStyle = '#38c8ff';
    ctx.lineWidth = px * 3;
    for (const q of points) {
      ctx.beginPath();
      ctx.arc(q.x, q.y, base * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  switch (joint.type) {
    case 'hinge': {
      if (opts.ground) groundMark(ctx, p.x, p.y - base, px);
      ctx.beginPath();
      ctx.arc(p.x, p.y, base, 0, Math.PI * 2);
      ctx.fillStyle = '#e9edf1';
      ctx.fill();
      ctx.lineWidth = base * 0.45;
      ctx.strokeStyle = '#38414b';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, base * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = '#38414b';
      ctx.fill();
      break;
    }
    case 'motor':
    case 'axle': {
      const isAxle = joint.type === 'axle';
      const c = isAxle ? '#3d7be0' : '#2fae5b';
      if (isAxle && points[1]) {
        // spring between chassis anchor and wheel center along the axis
        const q = points[1];
        drawCoil(ctx, q, p, base * 0.9, 5, '#7fa8e8', px);
      }
      if (opts.ground) groundMark(ctx, p.x, p.y - base * 1.6, px);
      const r = base * 1.6;
      const spin = opts.angle || 0;
      ctx.beginPath();
      const teeth = 8;
      for (let i = 0; i < teeth * 2; i++) {
        const a = spin + (i / (teeth * 2)) * Math.PI * 2;
        const rr = i % 2 ? r : r * 0.78;
        ctx.lineTo(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fillStyle = c;
      ctx.fill();
      ctx.lineWidth = px * 1.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.42, 0, Math.PI * 2);
      ctx.fillStyle = '#f4f7f9';
      ctx.fill();
      // direction arrow (forward = clockwise)
      ctx.strokeStyle = '#f4f7f9';
      ctx.lineWidth = r * 0.16;
      ctx.beginPath();
      const dir = joint.reverse ? -1 : 1;
      ctx.arc(p.x, p.y, r * 1.25, Math.PI * 0.75, Math.PI * 0.25, dir > 0);
      ctx.stroke();
      const ea = dir > 0 ? Math.PI * 0.25 : Math.PI * 0.75;
      const ex = p.x + Math.cos(ea) * r * 1.25, ey = p.y + Math.sin(ea) * r * 1.25;
      ctx.fillStyle = '#f4f7f9';
      ctx.beginPath();
      ctx.arc(ex, ey, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'weld': {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        ctx.lineTo(p.x + Math.cos(a) * base, p.y + Math.sin(a) * base);
      }
      ctx.closePath();
      ctx.fillStyle = joint.rigid === false ? '#d9a441' : '#aab4bf';
      ctx.fill();
      ctx.lineWidth = px * 1.5;
      ctx.strokeStyle = '#3c454f';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y, base * 0.35, 0, Math.PI * 2);
      ctx.fillStyle = '#3c454f';
      ctx.fill();
      if (opts.ground) groundMark(ctx, p.x, p.y - base, px);
      break;
    }
    case 'rope': {
      const [a, b] = points;
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const slack = Math.max(0, (opts.length ?? joint.length) - d);
      const sag = Math.min(slack * 0.6, (opts.length ?? joint.length) * 0.5);
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#5b3d1f';
      ctx.lineWidth = Math.max(px * 4, 0.07);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo((a.x + b.x) / 2, (a.y + b.y) / 2 - sag * 2, b.x, b.y);
      ctx.stroke();
      ctx.strokeStyle = '#c59a5c';
      ctx.lineWidth = Math.max(px * 2, 0.035);
      ctx.setLineDash([Math.max(px * 4, 0.06), Math.max(px * 3, 0.04)]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const [q, g] of [[a, joint.a === null], [b, joint.b === null]]) {
        if (g) groundMark(ctx, q.x, q.y, px);
        ctx.beginPath();
        ctx.arc(q.x, q.y, base * 0.6, 0, Math.PI * 2);
        ctx.fillStyle = '#5b3d1f';
        ctx.fill();
      }
      break;
    }
    case 'spring': {
      const [a, b] = points;
      drawCoil(ctx, a, b, base * 1.1, 9, '#6f7e8d', px);
      for (const [q, g] of [[a, joint.a === null], [b, joint.b === null]]) {
        if (g) groundMark(ctx, q.x, q.y, px);
        ctx.beginPath();
        ctx.arc(q.x, q.y, base * 0.7, 0, Math.PI * 2);
        ctx.fillStyle = '#3b4550';
        ctx.fill();
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

function drawCoil(ctx, a, b, width, coils, color, px) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const ux = dx / len, uy = dy / len;
  const nx = -uy, ny = ux;
  const lead = Math.min(len * 0.12, width * 1.5);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(a.x + ux * lead, a.y + uy * lead);
  const body = len - lead * 2;
  const n = coils * 2;
  for (let i = 1; i < n; i++) {
    const t = lead + (body * i) / n;
    const side = i % 2 ? 1 : -1;
    ctx.lineTo(a.x + ux * t + nx * width * side, a.y + uy * t + ny * width * side);
  }
  ctx.lineTo(b.x - ux * lead, b.y - uy * lead);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(px * 2.5, width * 0.35);
  ctx.lineJoin = 'round';
  ctx.stroke();
}

// ---------------------------------------------------------------- challenge objects

export function drawObjectBody(ctx, b, def, px) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  if (b.role === 'crate') {
    const w = b.w, h = b.h;
    ctx.fillStyle = def.id === 'pod' ? '#dfe6ee' : '#b8803f';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = def.id === 'pod' ? '#55657a' : '#6b4520';
    ctx.lineWidth = Math.max(px * 2, Math.min(w, h) * 0.08);
    ctx.strokeRect(-w / 2 + ctx.lineWidth / 2, -h / 2 + ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    ctx.beginPath();
    if (def.id === 'pod') {
      ctx.fillStyle = '#ff8a2a';
      ctx.fillRect(-w / 2, -h * 0.1, w, h * 0.2);
    } else {
      ctx.moveTo(-w / 2, -h / 2); ctx.lineTo(w / 2, h / 2);
      ctx.moveTo(w / 2, -h / 2); ctx.lineTo(-w / 2, h / 2);
      ctx.stroke();
    }
  } else if (b.role === 'ball') {
    ctx.beginPath();
    ctx.arc(0, 0, b.r, 0, Math.PI * 2);
    ctx.fillStyle = '#f3f3f0';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#ff7a1a';
    ctx.fillRect(-b.r, -b.r * 0.25, b.r * 2, b.r * 0.5);
    ctx.restore();
    ctx.strokeStyle = '#6b6b6b';
    ctx.lineWidth = px * 1.5;
    ctx.stroke();
  } else if (b.role === 'chassis') {
    const w = b.w, h = b.h;
    roundRectPath(ctx, -w / 2, -h / 2, w, h, h * 0.25);
    ctx.fillStyle = '#f2b632';
    ctx.fill();
    ctx.strokeStyle = '#8a5d00';
    ctx.lineWidth = px * 1.5;
    ctx.stroke();
    // cargo box
    ctx.fillStyle = '#9b6a35';
    ctx.fillRect(-w * 0.35, h / 2, w * 0.5, h * 1.3);
    ctx.strokeStyle = '#5e3c17';
    ctx.strokeRect(-w * 0.35, h / 2, w * 0.5, h * 1.3);
    // cab
    ctx.fillStyle = '#f2b632';
    ctx.fillRect(w * 0.2, h / 2, w * 0.28, h * 0.9);
    ctx.fillStyle = '#9fd8f5';
    ctx.fillRect(w * 0.26, h / 2 + h * 0.3, w * 0.16, h * 0.45);
  } else if (b.role === 'wheel') {
    drawWheel(ctx, { r: b.r, material: 'rubber' }, getMaterial('rubber'), px);
  }
  ctx.restore();
}

/** Debris shard. */
export function drawShard(ctx, d, px) {
  const mat = getMaterial(d.material);
  const p = d.body.getPosition();
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(d.body.getAngle());
  ctx.globalAlpha = Math.min(1, d.life);
  polyPath(ctx, d.verts);
  ctx.fillStyle = mat.colors.fill;
  ctx.fill();
  ctx.strokeStyle = mat.colors.edge;
  ctx.lineWidth = px;
  ctx.stroke();
  ctx.restore();
}

export { roundRectPath, polyPath };
